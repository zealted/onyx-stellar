// Deploys SkillEscrow to 0G Galileo testnet (chain 16602).
//   DEPLOYER_KEY=0x...  SIGNER_KEY=0x... (game server key)  [FEE_RECIPIENT=0x...]  [RPC_URL=...]  node scripts/deploy.js
// For TESTNET we also set stake limits low (0.001 .. 0.05) because the faucet only gives 0.1 0G per wallet per day.
const { ethers } = require('ethers'); const fs = require('fs'); const path = require('path');
const { compile } = require('./compile');
(async () => {
  const RPC = process.env.RPC_URL || 'https://evmrpc-testnet.0g.ai';
  const CHAIN = Number(process.env.CHAIN_ID || 16602);
  if (!process.env.DEPLOYER_KEY) throw new Error('DEPLOYER_KEY missing');
  if (!process.env.SIGNER_KEY && !process.env.SIGNER_ADDRESS) throw new Error('SIGNER_KEY (or SIGNER_ADDRESS) missing');
  const provider = new ethers.JsonRpcProvider(RPC, CHAIN, { staticNetwork: ethers.Network.from(CHAIN), batchMaxCount: 1 });
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CHAIN) throw new Error(`RPC is chain ${net.chainId}, expected ${CHAIN}`);
  const deployer = new ethers.Wallet(process.env.DEPLOYER_KEY, provider);
  const signerAddr = process.env.SIGNER_ADDRESS || new ethers.Wallet(process.env.SIGNER_KEY).address;
  const feeRecipient = process.env.FEE_RECIPIENT || deployer.address;
  console.log('deployer', deployer.address, 'balance', ethers.formatEther(await provider.getBalance(deployer.address)));
  const art = compile();
  const f = new ethers.ContractFactory(art.abi, art.bytecode, deployer);
  const c = await f.deploy(feeRecipient, signerAddr); await c.waitForDeployment();
  const addr = await c.getAddress();
  await (await c.setStakeLimits(ethers.parseEther(process.env.MIN_STAKE || '0.001'), ethers.parseEther(process.env.MAX_STAKE || '0.05'))).wait();
  const out = { chainId: CHAIN, rpc: RPC, escrow: addr, signer: signerAddr, feeRecipient, deployedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(__dirname, '..', 'deployment.json'), JSON.stringify(out, null, 2));
  console.log('SkillEscrow deployed:', addr, '\nExplorer: https://chainscan-galileo.0g.ai/address/' + addr, '\nNext: set ESCROW_ADDRESS in server/.env and CFG.escrow in client/tap-duel-room.html');
})().catch(e => { console.error(e.message || e); process.exit(1); });
