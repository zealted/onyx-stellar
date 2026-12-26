#![no_std]
//! Testnet skill escrow: players deposit equal stakes, the judge (game server) names the winner.
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env, Vec};

const TIMEOUT: u64 = 3600; // after this, anyone can trigger a refund

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum Error { BadInput = 1, NoRoom = 2, Closed = 3, Full = 4, AlreadyIn = 5, NotFull = 6, NotPlayer = 7, TooEarly = 8 }

#[contracttype]
#[derive(Clone)]
pub enum Key { Token, Judge, Next, Room(u32) }

#[contracttype]
#[derive(Clone)]
pub struct Room { pub stake: i128, pub size: u32, pub players: Vec<Address>, pub deadline: u64, pub done: bool }

#[contract]
pub struct SkillEscrow;

fn load(e: &Env, id: u32) -> Room {
    e.storage().persistent().get(&Key::Room(id)).unwrap_or_else(|| panic_with_error!(e, Error::NoRoom))
}
fn save(e: &Env, id: u32, r: &Room) {
    e.storage().persistent().set(&Key::Room(id), r);
    e.storage().persistent().extend_ttl(&Key::Room(id), 17_280, 120_960);
    e.storage().instance().extend_ttl(17_280, 120_960);
}
fn pay(e: &Env, from: &Address, to: &Address, amount: i128) {
    let t: Address = e.storage().instance().get(&Key::Token).unwrap();
    token::TokenClient::new(e, &t).transfer(from, &soroban_sdk::MuxedAddress::from(to.clone()), &amount);
}

#[contractimpl]
impl SkillEscrow {
    pub fn __constructor(e: Env, token: Address, judge: Address) {
        e.storage().instance().set(&Key::Token, &token);
        e.storage().instance().set(&Key::Judge, &judge);
    }

    /// Creator opens a room and deposits.
    pub fn open(e: Env, creator: Address, stake: i128, size: u32) -> u32 {
        creator.require_auth();
        if stake <= 0 || stake > 1_000_000_000_000 || !(2..=20).contains(&size) { panic_with_error!(&e, Error::BadInput) }
        let id: u32 = e.storage().instance().get(&Key::Next).unwrap_or(1);
        e.storage().instance().set(&Key::Next, &(id + 1));
        pay(&e, &creator, &e.current_contract_address(), stake);
        let mut players = Vec::new(&e);
        players.push_back(creator);
        save(&e, id, &Room { stake, size, players, deadline: e.ledger().timestamp() + TIMEOUT, done: false });
        id
    }

    pub fn join(e: Env, id: u32, player: Address) {
        player.require_auth();
        let mut r = load(&e, id);
        if r.done || e.ledger().timestamp() >= r.deadline { panic_with_error!(&e, Error::Closed) }
        if r.players.len() >= r.size { panic_with_error!(&e, Error::Full) }
        if r.players.contains(&player) { panic_with_error!(&e, Error::AlreadyIn) }
        pay(&e, &player, &e.current_contract_address(), r.stake);
        r.players.push_back(player);
        save(&e, id, &r);
    }

    /// Judge only. The winner must be one of the players and gets the whole pot.
    pub fn settle(e: Env, id: u32, winner: Address) {
        let judge: Address = e.storage().instance().get(&Key::Judge).unwrap();
        judge.require_auth();
        let mut r = load(&e, id);
        if r.done { panic_with_error!(&e, Error::Closed) }
        if r.players.len() < r.size { panic_with_error!(&e, Error::NotFull) }
        if !r.players.contains(&winner) { panic_with_error!(&e, Error::NotPlayer) }
        r.done = true;
        save(&e, id, &r);
        pay(&e, &e.current_contract_address(), &winner, r.stake * r.size as i128);
    }

    /// Unsettled after the deadline (or a draw): everyone gets their stake back.
    pub fn refund(e: Env, id: u32) {
        let mut r = load(&e, id);
        if r.done { panic_with_error!(&e, Error::Closed) }
        if e.ledger().timestamp() < r.deadline { panic_with_error!(&e, Error::TooEarly) }
        r.done = true;
        save(&e, id, &r);
        for p in r.players.iter() { pay(&e, &e.current_contract_address(), &p, r.stake); }
    }

    pub fn room(e: Env, id: u32) -> Room { load(&e, id) }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};

    fn setup(e: &Env) -> (SkillEscrowClient<'_>, token::TokenClient<'_>, Address, Address) {
        e.mock_all_auths();
        let asset = e.register_stellar_asset_contract_v2(Address::generate(e)).address();
        let c = SkillEscrowClient::new(e, &e.register(SkillEscrow, (asset.clone(), Address::generate(e))));
        let (a, b) = (Address::generate(e), Address::generate(e));
        for p in [&a, &b] { token::StellarAssetClient::new(e, &asset).mint(p, &100); }
        (c, token::TokenClient::new(e, &asset), a, b)
    }

    #[test]
    fn winner_takes_pot() {
        let e = Env::default();
        let (c, t, a, b) = setup(&e);
        let id = c.open(&a, &10, &2);
        c.join(&id, &b);
        c.settle(&id, &b);
        assert_eq!((t.balance(&a), t.balance(&b)), (90, 110));
        assert!(c.try_settle(&id, &b).is_err());
    }

    #[test]
    fn refunds_after_timeout() {
        let e = Env::default();
        let (c, t, a, _) = setup(&e);
        let id = c.open(&a, &10, &2);
        assert!(c.try_refund(&id).is_err());
        e.ledger().with_mut(|l| l.timestamp += TIMEOUT);
        c.refund(&id);
        assert_eq!(t.balance(&a), 100);
    }
}
