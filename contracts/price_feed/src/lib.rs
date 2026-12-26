#![no_std]
//! price_feed: a price oracle that stores ONE price PER COIN.
//! It answers the same call the price guard already uses: lastprice(asset).
//! Only the admin can write prices, so nobody else can move them.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, Env, Symbol, Vec,
};

// Same shapes as the old mock oracle, so the existing price guard can read it.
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

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Price(Asset),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInit = 1,
    NotInit = 2,
    BadInput = 3,
}

// Keep stored data alive: refresh when less than 1 day is left, extend to 7 days.
const DAY: u32 = 17_280;
const KEEP_MIN: u32 = DAY;
const KEEP_MAX: u32 = 7 * DAY;
// A price time may be at most this far ahead of the ledger clock (seconds).
const MAX_FUTURE_SECS: u64 = 600;

#[contract]
pub struct PriceFeed;

fn admin_of(env: &Env) -> Result<Address, Error> {
    env.storage()
        .instance()
        .get::<DataKey, Address>(&DataKey::Admin)
        .ok_or(Error::NotInit)
}

fn write_price(env: &Env, asset: Asset, price: i128, timestamp: u64) -> Result<(), Error> {
    if price <= 0 {
        return Err(Error::BadInput);
    }
    if timestamp > env.ledger().timestamp().saturating_add(MAX_FUTURE_SECS) {
        return Err(Error::BadInput);
    }
    let key = DataKey::Price(asset);
    env.storage()
        .persistent()
        .set(&key, &PriceData { price, timestamp });
    env.storage().persistent().extend_ttl(&key, KEEP_MIN, KEEP_MAX);
    Ok(())
}

#[contractimpl]
impl PriceFeed {
    /// One time setup: who may write prices.
    pub fn init(env: Env, admin: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(Error::AlreadyInit);
        }
        // The new admin must sign, so nobody can make someone else the admin.
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().extend_ttl(KEEP_MIN, KEEP_MAX);
        Ok(())
    }

    pub fn admin(env: Env) -> Result<Address, Error> {
        admin_of(&env)
    }

    /// Set one coin's price. Admin only.
    pub fn set_price(env: Env, asset: Asset, price: i128, timestamp: u64) -> Result<(), Error> {
        admin_of(&env)?.require_auth();
        env.storage().instance().extend_ttl(KEEP_MIN, KEEP_MAX);
        write_price(&env, asset, price, timestamp)
    }

    /// Set many coins at once (one transaction). Admin only.
    /// assets[i] gets prices[i]. Both lists must have the same length.
    pub fn set_prices(
        env: Env,
        assets: Vec<Asset>,
        prices: Vec<i128>,
        timestamp: u64,
    ) -> Result<(), Error> {
        admin_of(&env)?.require_auth();
        if assets.len() != prices.len() || assets.is_empty() {
            return Err(Error::BadInput);
        }
        env.storage().instance().extend_ttl(KEEP_MIN, KEEP_MAX);
        for i in 0..assets.len() {
            write_price(&env, assets.get_unchecked(i), prices.get_unchecked(i), timestamp)?;
        }
        Ok(())
    }

    /// The price guard calls this. None means "no price for this coin".
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().persistent().get(&DataKey::Price(asset))
    }
}

#[cfg(test)]
mod test;
