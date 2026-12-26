#![no_std]
//! Testnet game bank: deposit once, play many rounds.
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, BytesN, Env, MuxedAddress, Vec};

const TIMEOUT: u64 = 600; // an unsettled round can be refunded after 10 minutes

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum Error { BadInput = 1, NotEnough = 2, OverLimit = 3, RoundUsed = 4, NoRound = 5, Closed = 6, NotPlayer = 7, TooEarly = 8 }

#[contracttype]
#[derive(Clone)]
pub enum Key { Token, Judge, Acct(Address), Round(u64) }

/// `session` is a browser key the game server uses to check who is really playing.
#[contracttype]
#[derive(Clone)]
pub struct Account { pub balance: i128, pub max_stake: i128, pub session: BytesN<32> }

#[contracttype]
#[derive(Clone)]
pub struct Round { pub stake: i128, pub players: Vec<Address>, pub deadline: u64, pub done: bool }

#[contract]
pub struct GameBank;

fn fail(e: &Env, x: Error) -> ! { panic_with_error!(e, x) }
fn account(e: &Env, p: &Address) -> Account {
    e.storage().persistent().get(&Key::Acct(p.clone())).unwrap_or_else(|| fail(e, Error::NotEnough))
}
fn keep(e: &Env, k: &Key) {
    e.storage().persistent().extend_ttl(k, 17_280, 120_960);
    e.storage().instance().extend_ttl(17_280, 120_960);
}
fn save(e: &Env, p: &Address, a: &Account) {
    let k = Key::Acct(p.clone());
    e.storage().persistent().set(&k, a);
    keep(e, &k);
}
fn pay(e: &Env, from: &Address, to: &Address, amount: i128) {
    let t: Address = e.storage().instance().get(&Key::Token).unwrap();
    token::TokenClient::new(e, &t).transfer(from, &MuxedAddress::from(to.clone()), &amount);
}
fn judge(e: &Env) {
    let j: Address = e.storage().instance().get(&Key::Judge).unwrap();
    j.require_auth();
}
fn close(e: &Env, id: u64, winner: Option<Address>) {
    let k = Key::Round(id);
    let mut r: Round = e.storage().persistent().get(&k).unwrap_or_else(|| fail(e, Error::NoRound));
    if r.done { fail(e, Error::Closed) }
    let pot = r.stake * r.players.len() as i128;
    match winner {
        Some(w) => {
            if !r.players.contains(&w) { fail(e, Error::NotPlayer) }
            let mut a = account(e, &w);
            a.balance += pot;
            save(e, &w, &a);
        }
        None => for p in r.players.iter() {
            let mut a = account(e, &p);
            a.balance += r.stake;
            save(e, &p, &a);
        },
    }
    r.done = true;
    e.storage().persistent().set(&k, &r);
    keep(e, &k);
}

#[contractimpl]
impl GameBank {
    pub fn __constructor(e: Env, token: Address, judge: Address) {
        e.storage().instance().set(&Key::Token, &token);
        e.storage().instance().set(&Key::Judge, &judge);
    }

    pub fn deposit(e: Env, player: Address, amount: i128, max_stake: i128, session: BytesN<32>) {
        player.require_auth();
        if amount <= 0 || amount > 1_000_000_000_000 || max_stake <= 0 { fail(&e, Error::BadInput) }
        let old: i128 = e.storage().persistent().get::<Key, Account>(&Key::Acct(player.clone())).map_or(0, |a| a.balance);
        pay(&e, &player, &e.current_contract_address(), amount);
        save(&e, &player, &Account { balance: old + amount, max_stake, session });
    }

    /// The player alone can withdraw anything not locked in a round.
    pub fn withdraw(e: Env, player: Address, amount: i128) {
        player.require_auth();
        let mut a = account(&e, &player);
        if amount <= 0 || amount > a.balance { fail(&e, Error::NotEnough) }
        a.balance -= amount;
        save(&e, &player, &a);
        pay(&e, &e.current_contract_address(), &player, amount);
    }

    /// Judge only: take one stake from each player's balance.
    pub fn lock(e: Env, id: u64, players: Vec<Address>, stake: i128) {
        judge(&e);
        if stake <= 0 || !(2..=20).contains(&players.len()) { fail(&e, Error::BadInput) }
        if e.storage().persistent().has(&Key::Round(id)) { fail(&e, Error::RoundUsed) }
        for (i, p) in players.iter().enumerate() {
            if players.first_index_of(&p) != Some(i as u32) { fail(&e, Error::BadInput) }
            let mut a = account(&e, &p);
            if stake > a.max_stake { fail(&e, Error::OverLimit) }
            if stake > a.balance { fail(&e, Error::NotEnough) }
            a.balance -= stake;
            save(&e, &p, &a);
        }
        let k = Key::Round(id);
        e.storage().persistent().set(&k, &Round { stake, players, deadline: e.ledger().timestamp() + TIMEOUT, done: false });
        keep(&e, &k);
    }

    /// Judge only. No winner means a draw: stakes go straight back.
    pub fn settle(e: Env, id: u64, winner: Option<Address>) {
        judge(&e);
        close(&e, id, winner);
    }

    /// Anyone can free a round the server never settled.
    pub fn refund(e: Env, id: u64) {
        let r: Round = e.storage().persistent().get(&Key::Round(id)).unwrap_or_else(|| fail(&e, Error::NoRound));
        if e.ledger().timestamp() < r.deadline { fail(&e, Error::TooEarly) }
        close(&e, id, None);
    }

    pub fn account(e: Env, player: Address) -> Account { account(&e, &player) }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};

    fn setup(e: &Env) -> (GameBankClient<'_>, token::TokenClient<'_>, Address, Address) {
        e.mock_all_auths();
        let asset = e.register_stellar_asset_contract_v2(Address::generate(e)).address();
        let c = GameBankClient::new(e, &e.register(GameBank, (asset.clone(), Address::generate(e))));
        let (a, b) = (Address::generate(e), Address::generate(e));
        for p in [&a, &b] {
            token::StellarAssetClient::new(e, &asset).mint(p, &100);
            c.deposit(p, &50, &20, &BytesN::from_array(e, &[1; 32]));
        }
        (c, token::TokenClient::new(e, &asset), a, b)
    }

    #[test]
    fn play_and_withdraw() {
        let e = Env::default();
        let (c, t, a, b) = setup(&e);
        let both = Vec::from_array(&e, [a.clone(), b.clone()]);
        c.lock(&1, &both, &10);
        c.settle(&1, &Some(b.clone()));
        assert_eq!((c.account(&a).balance, c.account(&b).balance), (40, 60));
        assert!(c.try_settle(&1, &Some(b.clone())).is_err());
        c.withdraw(&b, &60);
        assert_eq!(t.balance(&b), 110);
    }

    #[test]
    fn limits_and_refunds() {
        let e = Env::default();
        let (c, _, a, b) = setup(&e);
        let both = Vec::from_array(&e, [a.clone(), b]);
        assert!(c.try_lock(&1, &both, &21).is_err());
        c.lock(&1, &both, &20);
        assert!(c.try_refund(&1).is_err());
        e.ledger().with_mut(|l| l.timestamp += TIMEOUT);
        c.refund(&1);
        assert_eq!(c.account(&a).balance, 50);
    }
}
