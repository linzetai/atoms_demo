import {randomUUID} from 'node:crypto'
import {failure} from './http.mjs'

const round=n=>Math.round(n*1e6)/1e6

// Revenue is accounted in hundredths of one credit. No floating point balances.
export function createEarnings(db) {
  db.run(`CREATE TABLE IF NOT EXISTS app_earnings(
    charge TEXT PRIMARY KEY REFERENCES credit_uses(id),project TEXT NOT NULL,operation TEXT NOT NULL,
    wallet TEXT NOT NULL,gross INTEGER NOT NULL,developer INTEGER NOT NULL,platform INTEGER NOT NULL,
    created INTEGER NOT NULL,CHECK(gross=developer+platform AND gross>0 AND developer>=0 AND platform>=0))`)
  db.run('CREATE INDEX IF NOT EXISTS earnings_by_wallet ON app_earnings(wallet,created)')
  db.run(`CREATE TABLE IF NOT EXISTS development_transfers(
    id TEXT PRIMARY KEY,wallet TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),created INTEGER NOT NULL)`)
  db.run('CREATE INDEX IF NOT EXISTS transfers_by_wallet ON development_transfers(wallet)')
  db.run(`CREATE TABLE IF NOT EXISTS development_debits(
    charge TEXT PRIMARY KEY REFERENCES credit_uses(id),amount INTEGER NOT NULL CHECK(amount>0))`)

  function allocate(charge,operation,developerPercent) {
    const row=db.get(`SELECT u.wallet AS payer, w.owner, u.project, u.free+u.pro AS price
      FROM credit_uses u JOIN projects p ON p.id=u.project JOIN workspaces w ON w.id=p.workspace
      WHERE u.id=? AND u.kind='app_ai' AND u.state='charged'`,charge)
    if(!row || row.owner===row.payer)return
    const gross=Math.round(row.price*100)
    const share=Math.round(row.price*developerPercent)
    db.run('INSERT INTO app_earnings VALUES(?,?,?,?,?,?,?,?)',charge,row.project,operation,
      row.owner,gross,share,gross-share,Date.now())
  }
  function development(wallet){
    const converted=db.get('SELECT coalesce(sum(amount),0) AS n FROM development_transfers WHERE wallet=?',wallet).n
    const spent=db.get(`SELECT coalesce(sum(d.amount),0) AS n FROM development_debits d JOIN credit_uses u ON d.charge=u.id
      WHERE u.wallet=? AND u.state IN ('reserved','charged')`,wallet).n
    return {converted,spent:round(spent),remaining:round(converted-spent)}
  }
  function summary(wallet){
    const {gross,earned}=db.get('SELECT coalesce(sum(gross),0) AS gross,coalesce(sum(developer),0) AS earned FROM app_earnings WHERE wallet=?',wallet)
    const {converted,remaining}=development(wallet)
    return {gross,earned,converted,remaining,available:earned-converted*100,percent:db.get("SELECT json_extract(document,'$.share') AS n FROM model_catalog ORDER BY revision DESC LIMIT 1")?.n??0}
  }
  function register(app,requireAccount,once){
    app.get('/api/credits/earnings',async request=>{
      const wallet=requireAccount(request).id
      const rows=db.all(`SELECT e.charge,e.operation,p.title,e.gross,e.developer,e.platform,e.created FROM app_earnings e
        JOIN projects p ON p.id=e.project WHERE e.wallet=? ORDER BY e.created DESC LIMIT 100`,wallet)
      const transfers=db.all('SELECT id,amount,created FROM development_transfers WHERE wallet=? ORDER BY created DESC LIMIT 100',wallet)
      return {...summary(wallet),rows,transfers}
    })
    app.post('/api/credits/earnings/convert',async request=>{
      const wallet=requireAccount(request).id
      const amount=request.body?.amount
      if(!Number.isSafeInteger(amount)||amount<1)throw failure(400,'请输入要转入的整数积分')
      if(!request.headers['idempotency-key'])throw failure(400,'缺少转换请求编号')
      return once(request,()=>{
        if(amount>Math.floor(summary(wallet).available/100))throw failure(409,'可转换余额不足，请刷新后重试')
        const id=randomUUID()
        db.run('INSERT INTO development_transfers VALUES(?,?,?,?)',id,wallet,amount,Date.now())
        return {id,amount}
      })
    })
  }
  return {register,allocate,development}
}
