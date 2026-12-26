// Compiles contracts/SkillEscrow.sol with solc 0.8.19 -> artifacts/SkillEscrow.json {abi, bytecode}
const solc = require('solc'); const fs = require('fs'); const path = require('path');
function compile() {
  const file = path.join(__dirname, '..', 'contracts', 'SkillEscrow.sol');
  const input = {
    language: 'Solidity',
    sources: { 'SkillEscrow.sol': { content: fs.readFileSync(file, 'utf8') } },
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errs = (out.errors || []).filter(e => e.severity === 'error');
  if (errs.length) throw new Error(errs.map(e => e.formattedMessage).join('\n'));
  const c = out.contracts['SkillEscrow.sol'].SkillEscrow;
  return { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object };
}
module.exports = { compile };
if (require.main === module) {
  const art = compile(); const dir = path.join(__dirname, '..', 'artifacts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SkillEscrow.json'), JSON.stringify(art)); console.log('compiled -> artifacts/SkillEscrow.json');
}
