// SPDX-License-Identifier: MIT
// v3 (hardening, NOT yet audited): fee is locked per room when the room is created; admin changes emit events.
pragma solidity 0.8.19;

/// @title Onyx Capital SkillEscrow
/// @notice Stake escrow for real-time skill games (Tap Duel, Reaction Duel, Last Man Standing, ...).
///         Skill games cannot be replayed on-chain, so a game server times the players and signs the result.
///         THIS IS A TRUST MODEL, unlike the commit-reveal contracts: players trust the server to time fairly.
///         What the contract still guarantees:
///           - the signer can only name a player of that room as the winner (or a draw); it can never send funds elsewhere
///           - if no result arrives within SETTLE_TIMEOUT of the lock, anyone can refund every stake (no fee)
///           - the owner can rotate the signer and pause new rooms; paused never blocks settlement, refunds or leaving
///
///  Flow
///   1. Anyone  createRoom(game, size) + stake           (game = a label 1 to 99 that tells the server which game and variant to run)
///   2. Others  joinRoom(id) + same stake                -> when full the room locks and the server starts the game
///   3. Winner  settle(id, winner, sig)                  -> sig = signer's signature over (this contract, chain, id, winner)
///               winner = address(0) means a draw: everyone is refunded in full, no fee
///   4. Anyone  refundStuck(id) after SETTLE_TIMEOUT if there was no result
///   5. A player can leaveRoom(id) while the room is still filling
contract SkillEscrow {
    enum Status { None, Open, Locked, Settled, Cancelled }

    uint64 public constant SETTLE_TIMEOUT = 45 minutes;   // longest game (5m tap) + connect window + margin
    uint8  public constant MAX_PLAYERS = 20;
    uint256 private constant PAY_GAS = 100_000;   // a hostile receiver can burn this much and no more, so it can never block a settlement or refund

    struct Room {
        uint256 stake;
        uint64  lockedAt;
        uint8   game;
        uint8   size;
        Status  status;
        uint16  feeBps;      // fee locked in when the room is created (owner changes never touch rooms already open)
    }

    address public owner;
    address public signer;
    address public feeRecipient;
    uint16  public feeBps = 500;
    uint16  public constant MAX_FEE_BPS = 1000;
    uint256 public minStake = 0.01 ether;
    uint256 public maxStake = 1 ether;
    bool    public paused;

    uint256 public nextRoomId = 1;
    mapping(uint256 => Room) public rooms;
    mapping(uint256 => address[]) private _players;
    mapping(address => uint256) public pending;

    uint256 private _lock = 1;

    event RoomCreated(uint256 indexed id, uint8 game, uint8 size, uint256 stake, address indexed creator);
    event Joined(uint256 indexed id, address indexed player, uint8 seat);
    event Left(uint256 indexed id, address indexed player);
    event RoomLocked(uint256 indexed id, uint64 lockedAt);
    event RoomSettled(uint256 indexed id, address indexed winner, uint256 payout, uint256 fee);
    event RoomRefunded(uint256 indexed id, bool byDraw);
    event SignerChanged(address indexed signer);
    event Withdrawn(address indexed to, uint256 amount);

    event FeeChanged(uint16 bps);
    event FeeRecipientChanged(address indexed recipient);
    event StakeLimitsChanged(uint256 minStake, uint256 maxStake);
    event PausedChanged(bool paused);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }
    modifier nonReentrant() { require(_lock == 1, "reentrant"); _lock = 2; _; _lock = 1; }

    constructor(address _feeRecipient, address _signer) {
        require(_feeRecipient != address(0), "fee recipient");
        require(_signer != address(0), "signer");
        owner = msg.sender;
        feeRecipient = _feeRecipient;
        signer = _signer;
    }

    function playersOf(uint256 id) external view returns (address[] memory) { return _players[id]; }
    function playerCount(uint256 id) external view returns (uint256) { return _players[id].length; }

    /// @notice the exact 32-byte hash the server signs (with the standard "\x19Ethereum Signed Message" prefix)
    function resultHash(uint256 id, address winner) public view returns (bytes32) {
        return keccak256(abi.encode("ONYX_SKILL_RESULT", address(this), block.chainid, id, winner));
    }

    // ------------------------------------------------------------ play
    function createRoom(uint8 game, uint8 size) external payable returns (uint256 id) {
        require(!paused, "paused");
        require(game >= 1 && game <= 99, "game");
        require(size >= 2 && size <= MAX_PLAYERS, "size");
        require(msg.value >= minStake && msg.value <= maxStake, "stake range");
        id = nextRoomId++;
        Room storage r = rooms[id];
        r.stake = msg.value; r.game = game; r.size = size; r.status = Status.Open;
        r.feeBps = feeBps;
        emit RoomCreated(id, game, size, msg.value, msg.sender);
        _add(id, r, msg.sender);
    }

    function joinRoom(uint256 id) external payable {
        Room storage r = rooms[id];
        require(r.status == Status.Open, "not open");
        require(!paused, "paused");
        require(msg.value == r.stake, "stake must match");
        address[] storage ps = _players[id];
        for (uint256 i = 0; i < ps.length; i++) require(ps[i] != msg.sender, "already in");
        _add(id, r, msg.sender);
    }

    function _add(uint256 id, Room storage r, address p) private {
        _players[id].push(p);
        emit Joined(id, p, uint8(_players[id].length - 1));
        if (_players[id].length == r.size) {
            r.status = Status.Locked;
            r.lockedAt = uint64(block.timestamp);
            emit RoomLocked(id, r.lockedAt);
        }
    }

    function leaveRoom(uint256 id) external nonReentrant {
        Room storage r = rooms[id];
        require(r.status == Status.Open, "not open");
        address[] storage ps = _players[id];
        uint256 n = ps.length;
        uint256 idx = type(uint256).max;
        for (uint256 i = 0; i < n; i++) { if (ps[i] == msg.sender) { idx = i; break; } }
        require(idx != type(uint256).max, "not in room");
        ps[idx] = ps[n - 1];
        ps.pop();
        if (n == 1) r.status = Status.Cancelled;
        emit Left(id, msg.sender);
        _pay(msg.sender, r.stake);
    }

    function settle(uint256 id, address winner, bytes calldata sig) external nonReentrant {
        Room storage r = rooms[id];
        require(r.status == Status.Locked, "not locked");
        require(_recover(resultHash(id, winner), sig) == signer, "bad signature");
        address[] storage ps = _players[id];
        r.status = Status.Settled;
        if (winner == address(0)) {                       // draw: refund everyone, no fee
            emit RoomRefunded(id, true);
            for (uint256 i = 0; i < ps.length; i++) _pay(ps[i], r.stake);
            return;
        }
        bool isPlayer;
        for (uint256 i = 0; i < ps.length; i++) if (ps[i] == winner) { isPlayer = true; break; }
        require(isPlayer, "winner not in room");
        uint256 pot = r.stake * r.size;
        uint256 fee = (pot * r.feeBps) / 10_000;
        uint256 payout = pot - fee;
        emit RoomSettled(id, winner, payout, fee);
        _pay(winner, payout);
        if (fee > 0) _pay(feeRecipient, fee);
    }

    function refundStuck(uint256 id) external nonReentrant {
        Room storage r = rooms[id];
        require(r.status == Status.Locked, "not locked");
        require(block.timestamp > r.lockedAt + SETTLE_TIMEOUT, "too early");
        r.status = Status.Cancelled;
        emit RoomRefunded(id, false);
        address[] storage ps = _players[id];
        for (uint256 i = 0; i < ps.length; i++) _pay(ps[i], r.stake);
    }

    function withdraw() external nonReentrant {
        uint256 amt = pending[msg.sender];
        require(amt > 0, "nothing pending");
        pending[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amt}("");
        require(ok, "send failed");
        emit Withdrawn(msg.sender, amt);
    }

    function _pay(address to, uint256 amt) private {
        (bool ok, ) = to.call{value: amt, gas: PAY_GAS}("");
        if (!ok) pending[to] += amt;
    }

    function _recover(bytes32 h, bytes calldata sig) private pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r; bytes32 s; uint8 v;
        assembly { r := calldataload(sig.offset) s := calldataload(add(sig.offset, 32)) v := byte(0, calldataload(add(sig.offset, 64))) }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);   // no malleable signatures
        return ecrecover(keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h)), v, r, s);
    }

    // ------------------------------------------------------------ admin
    function setSigner(address a) external onlyOwner { require(a != address(0), "zero"); signer = a; emit SignerChanged(a); }
    function setFee(uint16 bps) external onlyOwner { require(bps <= MAX_FEE_BPS, "fee too high"); feeBps = bps; emit FeeChanged(bps); }
    function setFeeRecipient(address a) external onlyOwner { require(a != address(0), "zero"); feeRecipient = a; emit FeeRecipientChanged(a); }
    function setStakeLimits(uint256 minS, uint256 maxS) external onlyOwner { require(minS > 0 && minS <= maxS, "limits"); minStake = minS; maxStake = maxS; emit StakeLimitsChanged(minS, maxS); }
    function setPaused(bool p) external onlyOwner { paused = p; emit PausedChanged(p); }
    function transferOwnership(address a) external onlyOwner { require(a != address(0), "zero"); emit OwnershipTransferred(owner, a); owner = a; }
}
