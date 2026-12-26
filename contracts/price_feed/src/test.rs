#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{testutils::{Address as _, Ledger as _}, vec, Env, Symbol};

fn setup() -> (Env, PriceFeedClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);
    let id = env.register(PriceFeed, ());
    let client = PriceFeedClient::new(&env, &id);
    let admin = Address::generate(&env);
    client.init(&admin);
    (env, client, admin)
}

fn coin(env: &Env, s: &str) -> Asset {
    Asset::Other(Symbol::new(env, s))
}

#[test]
fn stores_a_price_per_coin() {
    let (env, c, _) = setup();
    c.set_price(&coin(&env, "BTC"), &446_000_000_000, &1_000_000);
    c.set_price(&coin(&env, "ETH"), &25_000_000_000, &1_000_000);
    let btc = c.lastprice(&coin(&env, "BTC")).unwrap();
    let eth = c.lastprice(&coin(&env, "ETH")).unwrap();
    assert_eq!(btc.price, 446_000_000_000);
    assert_eq!(eth.price, 25_000_000_000);
    assert_eq!(btc.timestamp, 1_000_000);
}

#[test]
fn unknown_coin_has_no_price() {
    let (env, c, _) = setup();
    assert!(c.lastprice(&coin(&env, "DOGE")).is_none());
}

#[test]
fn batch_sets_many_coins() {
    let (env, c, _) = setup();
    let assets = vec![&env, coin(&env, "BTC"), coin(&env, "SOL"), coin(&env, "DOGE")];
    let prices = vec![&env, 100i128, 200i128, 300i128];
    c.set_prices(&assets, &prices, &1_000_000);
    assert_eq!(c.lastprice(&coin(&env, "SOL")).unwrap().price, 200);
    assert_eq!(c.lastprice(&coin(&env, "DOGE")).unwrap().price, 300);
}

#[test]
fn batch_rejects_uneven_lists() {
    let (env, c, _) = setup();
    let assets = vec![&env, coin(&env, "BTC"), coin(&env, "SOL")];
    let prices = vec![&env, 100i128];
    let r = c.try_set_prices(&assets, &prices, &1_000_000);
    assert!(r.is_err());
    assert!(c.lastprice(&coin(&env, "BTC")).is_none());
}

#[test]
fn rejects_zero_and_negative_prices() {
    let (env, c, _) = setup();
    assert!(c.try_set_price(&coin(&env, "BTC"), &0, &1_000_000).is_err());
    assert!(c.try_set_price(&coin(&env, "BTC"), &-5, &1_000_000).is_err());
}

#[test]
fn rejects_far_future_time() {
    let (env, c, _) = setup();
    // ledger time is 1_000_000, limit is +600
    assert!(c.try_set_price(&coin(&env, "BTC"), &100, &1_000_601).is_err());
    assert!(c.try_set_price(&coin(&env, "BTC"), &100, &1_000_600).is_ok());
}

#[test]
fn init_only_once() {
    let (env, c, _) = setup();
    let other = Address::generate(&env);
    assert!(c.try_init(&other).is_err());
}

#[test]
fn only_admin_can_set_prices() {
    use soroban_sdk::{testutils::{MockAuth, MockAuthInvoke}, IntoVal};
    let env = Env::default();
    env.ledger().set_timestamp(1_000_000);
    let id = env.register(PriceFeed, ());
    let c = PriceFeedClient::new(&env, &id);
    let admin = Address::generate(&env);
    // Sign ONLY the init call. Nothing else is authorised after this.
    env.mock_auths(&[MockAuth {
        address: &admin,
        invoke: &MockAuthInvoke {
            contract: &id,
            fn_name: "init",
            args: (admin.clone(),).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    c.init(&admin);
    // Writing a price without the admin's signature must fail.
    assert!(c.try_set_price(&coin(&env, "BTC"), &100, &1_000_000).is_err());
    assert!(c.lastprice(&coin(&env, "BTC")).is_none());
}

#[test]
fn init_needs_the_admins_signature() {
    let env = Env::default();
    let id = env.register(PriceFeed, ());
    let c = PriceFeedClient::new(&env, &id);
    let admin = Address::generate(&env);
    // no auth mocked at all
    assert!(c.try_init(&admin).is_err());
    assert!(c.try_admin().is_err());
}

#[test]
fn admin_signature_is_recorded_for_set_price() {
    let (env, c, admin) = setup();
    c.set_price(&coin(&env, "BTC"), &100, &1_000_000);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, admin);
}

#[test]
fn set_before_init_fails() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(PriceFeed, ());
    let c = PriceFeedClient::new(&env, &id);
    assert!(c.try_set_price(&coin(&env, "BTC"), &100, &0).is_err());
}

#[test]
fn newer_price_replaces_older() {
    let (env, c, _) = setup();
    c.set_price(&coin(&env, "BTC"), &100, &1_000_000);
    c.set_price(&coin(&env, "BTC"), &105, &1_000_030);
    let p = c.lastprice(&coin(&env, "BTC")).unwrap();
    assert_eq!(p.price, 105);
    assert_eq!(p.timestamp, 1_000_030);
}
