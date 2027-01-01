#![no_std]
use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error,
    Address, Env, Symbol, Vec,
};

// Same shape as the SEP-40 oracle interface (Reflector uses it).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub oracles: Vec<Address>,
    pub max_age: u64,      // seconds a price may be old
    pub max_dev_bps: u32,  // max gap from median, in basis points (100 = 1%)
    pub min_sources: u32,  // how many good prices we need
}

#[contracttype]
pub enum DataKey {
    Config,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInit = 1,
    NotInit = 2,
    BadConfig = 3,
    NotEnoughSources = 4,
    PriceDeviation = 5,
}

#[contract]
pub struct PriceGuard;

#[contractimpl]
impl PriceGuard {
    pub fn init(
        env: Env,
        admin: Address,
        oracles: Vec<Address>,
        max_age: u64,
        max_dev_bps: u32,
        min_sources: u32,
    ) {
        admin.require_auth();
        if env.storage().instance().has(&DataKey::Config) {
            panic_with_error!(&env, Error::AlreadyInit);
        }
        if min_sources == 0 || min_sources > oracles.len() || max_dev_bps > 10_000 {
            panic_with_error!(&env, Error::BadConfig);
        }
        let cfg = Config { oracles, max_age, max_dev_bps, min_sources };
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    pub fn config(env: Env) -> Config {
        Self::read_config(&env)
    }

    /// Safe price: median of fresh oracle prices.
    /// Fails if too few sources, or any source is too far from the median.
    pub fn get_price(env: Env, asset: Asset) -> i128 {
        let cfg = Self::read_config(&env);
        let now = env.ledger().timestamp();
        let mut prices: Vec<i128> = Vec::new(&env);

        for addr in cfg.oracles.iter() {
            let client = OracleClient::new(&env, &addr);
            if let Ok(Ok(Some(d))) = client.try_lastprice(&asset) {
                let fresh = now.saturating_sub(d.timestamp) <= cfg.max_age;
                if fresh && d.price > 0 {
                    prices.push_back(d.price);
                }
            }
        }

        let n = prices.len();
        if n < cfg.min_sources {
            panic_with_error!(&env, Error::NotEnoughSources);
        }

        // insertion sort
        for i in 1..n {
            let mut j = i;
            while j > 0 {
                let a = prices.get_unchecked(j - 1);
                let b = prices.get_unchecked(j);
                if a > b {
                    prices.set(j - 1, b);
                    prices.set(j, a);
                    j -= 1;
                } else {
                    break;
                }
            }
        }

        let median = if n % 2 == 1 {
            prices.get_unchecked(n / 2)
        } else {
            (prices.get_unchecked(n / 2 - 1) + prices.get_unchecked(n / 2)) / 2
        };

        for p in prices.iter() {
            let diff = if p > median { p - median } else { median - p };
            if diff * 10_000 > median * (cfg.max_dev_bps as i128) {
                panic_with_error!(&env, Error::PriceDeviation);
            }
        }

        median
    }

    fn read_config(env: &Env) -> Config {
        match env.storage().instance().get::<DataKey, Config>(&DataKey::Config) {
            Some(c) => c,
            None => panic_with_error!(env, Error::NotInit),
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Ledger, vec, Env};

    #[contract]
    pub struct MockOracle;

    #[contractimpl]
    impl MockOracle {
        pub fn set(env: Env, price: i128, ts: u64) {
            env.storage().instance().set(&0u32, &(price, ts));
        }
        pub fn lastprice(env: Env, _asset: Asset) -> Option<PriceData> {
            let v: Option<(i128, u64)> = env.storage().instance().get(&0u32);
            v.map(|(price, timestamp)| PriceData { price, timestamp })
        }
    }

    fn setup(env: &Env, prices: [(i128, u64); 3], min_sources: u32) -> PriceGuardClient<'_> {
        env.mock_all_auths();
        env.ledger().set_timestamp(1000);
        let mut addrs: Vec<Address> = Vec::new(env);
        for (p, ts) in prices {
            let id = env.register(MockOracle, ());
            MockOracleClient::new(env, &id).set(&p, &ts);
            addrs.push_back(id);
        }
        let guard_id = env.register(PriceGuard, ());
        let guard = PriceGuardClient::new(env, &guard_id);
        let admin = Address::generate(env);
        guard.init(&admin, &addrs, &300, &500, &min_sources); // 5% max gap
        guard
    }

    use soroban_sdk::testutils::Address as _;

    fn btc(env: &Env) -> Asset {
        Asset::Other(Symbol::new(env, "BTC"))
    }

    #[test]
    fn returns_median() {
        let env = Env::default();
        let g = setup(&env, [(100, 990), (102, 995), (101, 999)], 3);
        assert_eq!(g.get_price(&btc(&env)), 101);
    }

    #[test]
    fn skips_stale_price() {
        let env = Env::default();
        // third price is 1000s old, so only two fresh sources remain
        let g = setup(&env, [(100, 990), (102, 995), (500, 0)], 2);
        assert_eq!(g.get_price(&btc(&env)), 101);
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #5)")]
    fn rejects_far_price() {
        let env = Env::default();
        let g = setup(&env, [(100, 990), (101, 995), (200, 999)], 3);
        g.get_price(&btc(&env));
    }

    #[test]
    #[should_panic(expected = "Error(Contract, #4)")]
    fn rejects_too_few_sources() {
        let env = Env::default();
        let g = setup(&env, [(100, 990), (101, 0), (102, 0)], 2);
        g.get_price(&btc(&env));
    }
}
