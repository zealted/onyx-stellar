#![no_std]
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error, token,
    Address, Env, Symbol,
};

const GRACE_SECONDS: u64 = 604_800; // 7 days after deadline, then anyone can refund
const TTL_THRESHOLD: u32 = 50_000;
const TTL_EXTEND: u32 = 200_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

// The price guard contract. We only need get_price.
#[contractclient(name = "GuardClient")]
pub trait Guard {
    fn get_price(env: Env, asset: Asset) -> i128;
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Open,
    Matched,
    Settled,
    Cancelled,
}

#[contracttype]
#[derive(Clone)]
pub struct Bet {
    pub creator: Address,         // bets price will be AT or ABOVE target
    pub opponent: Option<Address>, // bets price will be BELOW target
    pub token: Address,
    pub asset: Asset,
    pub target: i128,
    pub stake: i128,
    pub deadline: u64,
    pub status: Status,
}

#[contracttype]
pub enum DataKey {
    Guard,
    Count,
    Bet(u32),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInit = 1,
    NotInit = 2,
    BadInput = 3,
    NotFound = 4,
    WrongState = 5,
    TooLate = 6,
    TooEarly = 7,
    SameUser = 8,
}

#[contract]
pub struct BetMarket;

#[contractimpl]
impl BetMarket {
    pub fn init(env: Env, guard: Address) {
        if env.storage().instance().has(&DataKey::Guard) {
            panic_with_error!(&env, Error::AlreadyInit);
        }
        env.storage().instance().set(&DataKey::Guard, &guard);
    }

    /// Creator locks a stake and bets the price will be >= target at the deadline.
    pub fn create_bet(
        env: Env,
        creator: Address,
        token: Address,
        asset: Asset,
        target: i128,
        stake: i128,
        deadline: u64,
    ) -> u32 {
        creator.require_auth();
        if !env.storage().instance().has(&DataKey::Guard) {
            panic_with_error!(&env, Error::NotInit);
        }
        if stake <= 0 || target <= 0 || deadline <= env.ledger().timestamp() {
            panic_with_error!(&env, Error::BadInput);
        }

        token::Client::new(&env, &token).transfer(
            &creator,
            &env.current_contract_address(),
            &stake,
        );

        let id: u32 = env
            .storage()
            .instance()
            .get::<DataKey, u32>(&DataKey::Count)
            .unwrap_or(0);
        let bet = Bet {
            creator,
            opponent: None,
            token,
            asset,
            target,
            stake,
            deadline,
            status: Status::Open,
        };
        Self::save(&env, id, &bet);
        env.storage().instance().set(&DataKey::Count, &(id + 1));
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        id
    }

    /// Opponent matches the stake and bets the price will be BELOW target.
    pub fn join(env: Env, id: u32, opponent: Address) {
        opponent.require_auth();
        let mut bet = Self::load(&env, id);
        if bet.status != Status::Open {
            panic_with_error!(&env, Error::WrongState);
        }
        if env.ledger().timestamp() >= bet.deadline {
            panic_with_error!(&env, Error::TooLate);
        }
        if opponent == bet.creator {
            panic_with_error!(&env, Error::SameUser);
        }

        token::Client::new(&env, &bet.token).transfer(
            &opponent,
            &env.current_contract_address(),
            &bet.stake,
        );
        bet.opponent = Some(opponent);
        bet.status = Status::Matched;
        Self::save(&env, id, &bet);
    }

    /// Creator takes the stake back if nobody joined.
    pub fn cancel(env: Env, id: u32) {
        let mut bet = Self::load(&env, id);
        bet.creator.require_auth();
        if bet.status != Status::Open {
            panic_with_error!(&env, Error::WrongState);
        }
        token::Client::new(&env, &bet.token).transfer(
            &env.current_contract_address(),
            &bet.creator,
            &bet.stake,
        );
        bet.status = Status::Cancelled;
        Self::save(&env, id, &bet);
    }

    /// After the deadline, anyone can settle. The price comes from the price guard,
    /// so a stale or manipulated price makes this call fail instead of paying wrong.
    pub fn settle(env: Env, id: u32) -> Address {
        let mut bet = Self::load(&env, id);
        if bet.status != Status::Matched {
            panic_with_error!(&env, Error::WrongState);
        }
        if env.ledger().timestamp() < bet.deadline {
            panic_with_error!(&env, Error::TooEarly);
        }
        let opponent = match bet.opponent.clone() {
            Some(o) => o,
            None => panic_with_error!(&env, Error::WrongState),
        };

        let guard: Address = match env.storage().instance().get::<DataKey, Address>(&DataKey::Guard) {
            Some(g) => g,
            None => panic_with_error!(&env, Error::NotInit),
        };
        let price = GuardClient::new(&env, &guard).get_price(&bet.asset);

        let winner = if price >= bet.target { bet.creator.clone() } else { opponent };
        token::Client::new(&env, &bet.token).transfer(
            &env.current_contract_address(),
            &winner,
            &(bet.stake * 2),
        );
        bet.status = Status::Settled;
        Self::save(&env, id, &bet);
        winner
    }

    /// Safety exit: if nobody settled for 7 days after the deadline, give both stakes back.
    pub fn refund(env: Env, id: u32) {
        let mut bet = Self::load(&env, id);
        if bet.status != Status::Matched {
            panic_with_error!(&env, Error::WrongState);
        }
        if env.ledger().timestamp() <= bet.deadline + GRACE_SECONDS {
            panic_with_error!(&env, Error::TooEarly);
        }
        let opponent = match bet.opponent.clone() {
            Some(o) => o,
            None => panic_with_error!(&env, Error::WrongState),
        };
        let t = token::Client::new(&env, &bet.token);
        let me = env.current_contract_address();
        t.transfer(&me, &bet.creator, &bet.stake);
        t.transfer(&me, &opponent, &bet.stake);
        bet.status = Status::Cancelled;
        Self::save(&env, id, &bet);
    }

    pub fn get_bet(env: Env, id: u32) -> Bet {
        Self::load(&env, id)
    }

    pub fn count(env: Env) -> u32 {
        env.storage()
            .instance()
            .get::<DataKey, u32>(&DataKey::Count)
            .unwrap_or(0)
    }

    fn load(env: &Env, id: u32) -> Bet {
        match env.storage().persistent().get::<DataKey, Bet>(&DataKey::Bet(id)) {
            Some(b) => b,
            None => panic_with_error!(env, Error::NotFound),
        }
    }

    fn save(env: &Env, id: u32, bet: &Bet) {
        let key = DataKey::Bet(id);
        env.storage().persistent().set(&key, bet);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::Env;

    #[contract]
    pub struct MockGuard;

    #[contractimpl]
    impl MockGuard {
        pub fn set(env: Env, price: i128) {
            env.storage().instance().set(&0u32, &price);
        }
        pub fn get_price(env: Env, _asset: Asset) -> i128 {
            env.storage().instance().get::<u32, i128>(&0u32).unwrap_or(0)
        }
    }

    fn setup(env: &Env) -> (BetMarketClient<'_>, MockGuardClient<'_>, Address, Address, Address) {
        env.mock_all_auths();
        env.ledger().set_timestamp(1000);

        let admin = Address::generate(env);
        let sac = env.register_stellar_asset_contract_v2(admin);
        let token = sac.address();
        let alice = Address::generate(env);
        let bob = Address::generate(env);
        let minter = token::StellarAssetClient::new(env, &token);
        minter.mint(&alice, &1000);
        minter.mint(&bob, &1000);

        let guard_id = env.register(MockGuard, ());
        let market_id = env.register(BetMarket, ());
        let market = BetMarketClient::new(env, &market_id);
        market.init(&guard_id);
        (market, MockGuardClient::new(env, &guard_id), token, alice, bob)
    }

    fn btc(env: &Env) -> Asset {
        Asset::Other(Symbol::new(env, "BTC"))
    }

    #[test]
    fn creator_wins_when_price_at_or_above_target() {
        let env = Env::default();
        let (market, guard, token, alice, bob) = setup(&env);
        let id = market.create_bet(&alice, &token, &btc(&env), &100, &100, &2000);
        market.join(&id, &bob);
        env.ledger().set_timestamp(2000);
        guard.set(&150);
        assert_eq!(market.settle(&id), alice);
        let t = token::Client::new(&env, &token);
        assert_eq!(t.balance(&alice), 1100);
        assert_eq!(t.balance(&bob), 900);
    }

    #[test]
    fn opponent_wins_when_price_below_target() {
        let env = Env::default();
        let (market, guard, token, alice, bob) = setup(&env);
        let id = market.create_bet(&alice, &token, &btc(&env), &100, &100, &2000);
        market.join(&id, &bob);
        env.ledger().set_timestamp(2000);
        guard.set(&50);
        assert_eq!(market.settle(&id), bob);
        let t = token::Client::new(&env, &token);
        assert_eq!(t.balance(&bob), 1100);
        assert_eq!(t.balance(&alice), 900);
    }

    #[test]
    fn creator_can_cancel_open_bet() {
        let env = Env::default();
        let (market, _guard, token, alice, _bob) = setup(&env);
        let id = market.create_bet(&alice, &token, &btc(&env), &100, &100, &2000);
        market.cancel(&id);
        assert_eq!(token::Client::new(&env, &token).balance(&alice), 1000);
        assert_eq!(market.get_bet(&id).status, Status::Cancelled);
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #7)")]
    fn cannot_settle_before_deadline() {
        let env = Env::default();
        let (market, guard, token, alice, bob) = setup(&env);
        let id = market.create_bet(&alice, &token, &btc(&env), &100, &100, &2000);
        market.join(&id, &bob);
        guard.set(&150);
        market.settle(&id);
    }

    #[test]
    fn refund_after_grace_period() {
        let env = Env::default();
        let (market, _guard, token, alice, bob) = setup(&env);
        let id = market.create_bet(&alice, &token, &btc(&env), &100, &100, &2000);
        market.join(&id, &bob);
        env.ledger().set_timestamp(2000 + GRACE_SECONDS + 1);
        market.refund(&id);
        let t = token::Client::new(&env, &token);
        assert_eq!(t.balance(&alice), 1000);
        assert_eq!(t.balance(&bob), 1000);
    }
}
