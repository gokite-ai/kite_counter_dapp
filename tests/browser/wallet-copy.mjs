// Playwright CLI提供真实Chrome page；不读取系统剪贴板，不复制组件实现。
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = "http://127.0.0.1:5201";
  await page.context().route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const pause = () => page.waitForTimeout(30);
  const open = async () => { await page.getByRole("button", {name:"Connected wallet",exact:true}).click(); await pause(); };
  const close = async () => { await page.getByRole("button", {name:"Close wallet dialog",exact:true}).click(); await pause(); };
  const copy = () => page.getByRole("button", {name:"Copy address",exact:true}).click();
  const settle = async (index=0,reject=false) => {
    await page.evaluate(({index,reject}) => window.__settleWalletCopy(index,reject),{index,reject});await pause();
  };
  const replace = async (kind="b") => {await page.evaluate(kind => window.__replaceWalletCopySession(kind),kind);await pause();};
  const state = () => page.evaluate(() => {
    const dialog=document.querySelector("dialog");
    const button=dialog?.querySelector(".wallet-actions > button");
    return {open:dialog?.open??false,address:dialog?.querySelector(".wallet-address")?.textContent??"",
      feedback:dialog?.querySelector(".wallet-panel > p[role=status]")?.textContent??"",
      disabled:button?.disabled??null,busy:button?.getAttribute("aria-busy")??null,
      writes:window.__walletCopyWrites,errors:window.__walletCopyErrors,
      disconnects:window.__walletCopyDisconnects,connects:window.__walletCopyConnects};
  });
  const clean=s=>s.errors.length===0&&s.connects===0;
  const results=[];
  const names=["pending-single-flight","successful-copy-control","async-rejection-control","sync-throw-control","unavailable-api-control","retry-control",
    "session-change-success","session-change-rejection","session-change-after-success","same-account-new-session",
    "close-reopen-success","close-reopen-rejection","replacement-copy-after-pending","disconnect-reconnect",
    "unmounted-completion-control","closed-then-settled-control"];
  for (const name of names) {
    try {
      await page.goto(origin+"/tests/browser/wallet-copy-fixture.html");
      await page.waitForFunction(()=>window.__walletCopyReady);
      if(name==="sync-throw-control")await page.evaluate(()=>window.__renderWalletCopy({mode:"throw"}));
      if(name==="unavailable-api-control")await page.evaluate(()=>window.__renderWalletCopy({mode:"missing"}));
      await open();
      if(name==="pending-single-flight") {
        await page.evaluate(()=>{const button=document.querySelector(".wallet-actions > button");button.click();button.click();});
      } else await copy();
      await pause();
      let passed;
      if(name==="pending-single-flight") {
        const pending=await state();
        passed=pending.writes.length===1&&pending.disabled&&pending.busy==="true"&&!pending.feedback&&clean(pending);
        await page.evaluate(()=>window.__settleAllWalletCopies());await pause();
      } else if(name==="successful-copy-control") {
        const before=await state();await settle();const after=await state();
        passed=!before.feedback&&after.feedback==="Address copied."&&!after.disabled&&after.writes.length===1
          &&after.writes[0]===after.address&&clean(after);
      } else if(["async-rejection-control","sync-throw-control","unavailable-api-control"].includes(name)) {
        if(name==="async-rejection-control")await settle(0,true);
        const s=await state();passed=s.feedback==="Could not copy the address."&&!s.disabled&&clean(s);
      } else if(name==="retry-control") {
        await settle(0,true);await copy();await settle(1);const s=await state();
        passed=s.feedback==="Address copied."&&s.writes.length===2&&clean(s);
      } else if(name==="session-change-after-success") {
        await settle();await replace();const s=await state();
        passed=!s.feedback&&!s.disabled&&s.address==="0x"+"b".repeat(40)&&clean(s);
      } else if(name.startsWith("session-change")||name==="same-account-new-session") {
        await replace(name==="same-account-new-session"?"same":"b");
        await settle(0,name.endsWith("rejection"));const s=await state();
        passed=!s.feedback&&!s.disabled&&clean(s);
      } else if(name.startsWith("close-reopen")) {
        await close();await open();await settle(0,name.endsWith("rejection"));const s=await state();
        passed=s.open&&!s.feedback&&!s.disabled&&clean(s);
      } else if(name==="replacement-copy-after-pending") {
        await replace();const before=await state();await settle();const stale=await state();
        await copy();await settle(1);const s=await state();
        passed=before.disabled&&!before.feedback&&!stale.feedback&&s.feedback==="Address copied."
          &&s.writes.length===2&&s.writes[1]===s.address&&clean(s);
      } else if(name==="disconnect-reconnect") {
        await page.getByRole("button",{name:"Disconnect",exact:true}).click();await pause();
        await replace();await open();await settle();const s=await state();
        passed=s.open&&s.disconnects===1&&!s.feedback&&!s.disabled&&clean(s);
      } else if(name==="unmounted-completion-control") {
        await page.evaluate(()=>window.__unmountWalletCopy());await settle();const s=await state();
        passed=!s.open&&!s.address&&clean(s);
      } else {
        await close();await settle();await open();const s=await state();
        passed=s.open&&!s.feedback&&!s.disabled&&clean(s);
      }
      results.push({name,passed:Boolean(passed),observed:await state()});
    } catch(error) {
      results.push({name,passed:false,fixtureError:String(error)});
    } finally {await page.goto("about:blank");}
  }
  return {total:results.length,passed:results.filter(x=>x.passed).length,failed:results.filter(x=>!x.passed).map(x=>x.name),
    fixtureErrors:results.filter(x=>x.fixtureError).length,results,fixtureOnly:true,componentMountedByApp:true,
    actualMainAppExercised:false,systemClipboardAccessed:false,realWalletSigningRPCOrPayment:false};
}
