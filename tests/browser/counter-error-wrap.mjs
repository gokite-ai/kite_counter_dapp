// 用真实App和钱包提交流程观察错误文本布局；传输为本地固定响应，不触发签名或链上广播。
async (page) => {
  const origin='http://127.0.0.1:5221';
  const results=[],pageErrors=[];
  page.setDefaultTimeout(6000);
  page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin)return route.continue();
    if(url.origin!=='https://rpc-testnet.gokite.ai')return route.abort();
    const answer=query=>{
      const values={eth_call:`0x${'3'.padStart(64,'0')}`,eth_chainId:'0x940',eth_blockNumber:'0x1'};
      if(!Object.hasOwn(values,query.method))throw new Error(`Unexpected local read: ${query.method}`);
      return {jsonrpc:'2.0',id:query.id,result:values[query.method]};
    };
    const payload=route.request().postDataJSON();
    return route.fulfill({json:Array.isArray(payload)?payload.map(answer):answer(payload)});
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5221')return;
    localStorage.clear();sessionStorage.clear();
    window.__layoutError='The wallet could not submit the transaction.';
    window.__layoutSubmissions=0;
    const provider={on(){},removeListener(){},async request({method}){
      if(method==='eth_accounts'||method==='eth_requestAccounts')return [`0x${'1'.repeat(40)}`];
      if(method==='eth_chainId')return '0x940';
      if(method!=='eth_sendTransaction')throw new Error(`Unexpected local wallet method: ${method}`);
      window.__layoutSubmissions++;
      throw Object.assign(new Error(window.__layoutError),{code:-32000});
    }};
    Object.defineProperty(window,'ethereum',{configurable:true,value:provider});
  });
  const messages={
    short:'The wallet could not submit the transaction.',
    identifier:`Wallet request failed (requestId=0x${'ab'.repeat(32)}). Please check wallet activity.`,
    diagnostic:`Transaction submission failed: ${JSON.stringify({code:-32000,transaction:{from:`0x${'1'.repeat(40)}`,to:`0x${'2'.repeat(40)}`,data:`0x${'ab'.repeat(64)}`}})}`,
  };
  for(const width of [320,375,1024])for(const [kind,message] of Object.entries(messages)){
    try{
      await page.setViewportSize({width,height:1000});await page.goto(origin);
      await page.waitForFunction(()=>document.querySelector('section > p[aria-live="polite"]')?.textContent==='3');
      await page.getByRole('button',{name:'Connect wallet',exact:true}).click();
      await page.getByRole('button',{name:'Browser wallet',exact:true}).click();
      await page.getByRole('button',{name:'Done',exact:true}).click();
      await page.evaluate(value=>{window.__layoutError=value;},message);
      await page.getByRole('button',{name:'+1',exact:true}).click();
      await page.getByRole('alert').filter({hasText:message}).waitFor();
      const observed=await page.getByRole('alert').filter({hasText:message}).evaluate(element=>{
        const box=element.getBoundingClientRect(),section=element.closest('section').getBoundingClientRect();
        return {text:element.textContent,clientWidth:element.clientWidth,scrollWidth:element.scrollWidth,left:box.left,right:box.right,sectionLeft:section.left,sectionRight:section.right,pageWidth:document.documentElement.scrollWidth,viewport:innerWidth,overflowX:getComputedStyle(element).overflowX,whiteSpace:getComputedStyle(element).whiteSpace};
      });
      const control=await page.getByRole('button',{name:'+1',exact:true}).isEnabled();
      const submissions=await page.evaluate(()=>window.__layoutSubmissions);
      const passed=observed.text===message&&observed.scrollWidth<=observed.clientWidth+1&&observed.pageWidth<=width+1&&control&&submissions===1;
      results.push({width,kind,passed,observed,retryEnabled:control,submissions});
    }catch(error){results.push({width,kind,passed:false,error:String(error)});}
    finally{await page.goto('about:blank');}
  }
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppAndWallet:true,componentsOrStylesReplaced:false,realWalletSigningOrPayment:false};
}
