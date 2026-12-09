// 实际App/钱包适配器/Ethers流程；仅隔离传输与剪贴板Promise，不替换组件或App状态。
async (page) => {
  const origin = 'http://127.0.0.1:5220';
  const results = [], pageErrors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'https://rpc-testnet.gokite.ai') return route.abort();
    const answer = query => {
      const envelope = {jsonrpc:'2.0',id:query.id};
      if (query.method === 'eth_getTransactionReceipt') return {...envelope,result:{
        transactionHash:query.params[0],transactionIndex:'0x0',blockHash:`0x${'cd'.repeat(32)}`,blockNumber:'0x1',
        from:`0x${'1'.repeat(40)}`,to:'0x67924334CAC5f87ce009FF0568E01930a74A1aEA',cumulativeGasUsed:'0x5208',gasUsed:'0x5208',effectiveGasPrice:'0x1',logs:[],logsBloom:`0x${'00'.repeat(256)}`,status:'0x0',type:'0x0',
      }};
      const values={eth_call:`0x${'3'.padStart(64,'0')}`,eth_chainId:'0x940',eth_blockNumber:'0x1'};
      if (!Object.hasOwn(values,query.method)) throw new Error(`Unexpected local read method: ${query.method}`);
      return {...envelope,result:values[query.method]};
    };
    const payload=route.request().postDataJSON();
    return route.fulfill({json:Array.isArray(payload)?payload.map(answer):answer(payload)});
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5220') return;
    localStorage.clear();sessionStorage.clear();
    window.__hashCopyAttempts=[];window.__hashCopySends=[];window.__hashCopyRejectNext=false;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText(value) {
        const attempt={value,settled:false};
        const pending=new Promise((resolve,reject)=>Object.assign(attempt,{resolve,reject}));
        attempt.completion=pending.then(value=>{attempt.settled=true;return value;},error=>{attempt.settled=true;throw error;});
        window.__hashCopyAttempts.push(attempt);
        return attempt.completion;
      },
    }});
    const provider={on(){},removeListener(){},async request({method,params}) {
      if (method==='eth_accounts'||method==='eth_requestAccounts') return [`0x${'1'.repeat(40)}`];
      if (method==='eth_chainId') return '0x940';
      if (method!=='eth_sendTransaction') throw new Error(`Unexpected local wallet method: ${method}`);
      if (window.__hashCopyRejectNext) {
        window.__hashCopyRejectNext=false;
        throw Object.assign(new Error('Local wallet rejection'),{code:4001});
      }
      window.__hashCopySends.push(params[0]);
      return `0x${String(window.__hashCopySends.length).padStart(64,'0')}`;
    }};
    Object.defineProperty(window,'ethereum',{configurable:true,value:provider});
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const hash=index=>`0x${String(index).padStart(64,'0')}`;
  const copyButton=()=>page.getByRole('button',{name:/^(Copy hash|Copying…|Copied!)$/});
  const copyError=()=>page.getByRole('alert').filter({hasText:'Unable to copy the transaction hash.'});
  async function submit(index) {
    await page.getByRole('button',{name:'+1',exact:true}).click();
    await page.locator(`section a[title="${hash(index)}"]`).waitFor();
    await page.getByRole('status').filter({hasText:'Transaction reverted on Kite Testnet'}).waitFor();
  }
  async function settle(index,success) {
    await page.evaluate(async ({index,success})=>{
      const attempt=window.__hashCopyAttempts[index];
      if(success)attempt.resolve();else attempt.reject(new Error('Local clipboard refused'));
      await attempt.completion.catch(()=>{});
      // 等到真实浏览器重绘，避免负向断言早于React异步回调提交。
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },{index,success});
  }
  async function scenario(name,run) {
    try {
      await page.setViewportSize({width:1024,height:900});await page.goto(origin);
      await page.waitForFunction(()=>document.querySelector('section > p[aria-live="polite"]')?.textContent==='3');
      await page.getByRole('button',{name:'Connect wallet',exact:true}).click();
      await page.getByRole('button',{name:'Browser wallet',exact:true}).click();
      await page.getByRole('button',{name:'Done',exact:true}).click();
      await submit(1);await run();
      const copiedValues=await page.evaluate(()=>window.__hashCopyAttempts.map(attempt=>attempt.value));
      check(copiedValues.every(value=>/^0x[0-9a-f]{64}$/.test(value)),'clipboard must receive a complete displayed hash');
      results.push({name,passed:true,copiedValues});
    } catch(error) {results.push({name,passed:false,error:String(error)});}
    finally {await page.goto('about:blank');}
  }
  await scenario('current clipboard failure remains visible for the active transaction',async()=>{
    await copyButton().click();await settle(0,false);check(await copyError().count()===1,'current clipboard refusal was not displayed');
  });
  await scenario('one pending clipboard write serializes repeated copy requests',async()=>{
    await copyButton().click();check(await copyButton().isDisabled(),'pending copy button permits another clipboard write');
    check(await page.evaluate(()=>window.__hashCopyAttempts.length)===1,'a single copy must start only one write');
    await settle(0,true);check(await copyButton().textContent()==='Copied!','completed current copy did not report success');
  });
  await scenario('old clipboard rejection cannot publish an error into a later transaction',async()=>{
    await copyButton().click();await submit(2);await settle(0,false);
    check(await copyError().count()===0,'old hash copy failure leaked into the new transaction');
    check(await page.locator(`section a[title="${hash(2)}"]`).count()===1,'new transaction hash changed');
  });
  await scenario('old clipboard success never claims the later transaction hash was copied',async()=>{
    await copyButton().click();await submit(2);await settle(0,true);
    check(await copyButton().textContent()==='Copy hash','old completion marked the new hash copied');
  });
  await scenario('successful retry clears the current clipboard error',async()=>{
    await copyButton().click();await settle(0,false);check(await copyError().count()===1,'failed attempt control missing');
    await copyButton().click();await settle(1,true);
    check(await copyButton().textContent()==='Copied!','retry did not report success');
    check(await copyError().count()===0,'successful retry left its obsolete copy error visible');
  });
  await scenario('old clipboard rejection cannot overwrite a newer wallet rejection',async()=>{
    await copyButton().click();await page.evaluate(()=>{window.__hashCopyRejectNext=true;});
    await page.getByRole('button',{name:'+1',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'Transaction rejected in the wallet.'}).waitFor();
    await settle(0,false);
    check(await page.getByRole('alert').filter({hasText:'Transaction rejected in the wallet.'}).count()===1,'old clipboard failure overwrote the newer wallet rejection');
    check(await copyError().count()===0,'obsolete clipboard error remained after the transaction changed');
  });
  return {results,pageErrors,passed:results.filter(x=>x.passed).length,failed:results.filter(x=>!x.passed).length,actualAppAndWalletAndEthers:true,componentsOrStylesReplaced:false,clipboardTransportMocked:true,physicalClipboardIntegrationClaimed:false,realWalletRPCSigningOrPayment:false};
}
