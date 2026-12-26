import { useEffect, useLayoutEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import "./wallet-dialog.css";

const steps = ["Select", "Approve", "Result"];
const titles = ["Connect a wallet", "Approve connection", "Connection result"];
const walletShape = PropTypes.shape({
  id: PropTypes.string.isRequired,
  name: PropTypes.string.isRequired,
  icon: PropTypes.string,
});

function WalletIcon({ icon }) {
  const [failedIcon, setFailedIcon] = useState(null);
  return (
    <span className="wallet-icon" aria-hidden="true">
      {icon && icon !== failedIcon
        ? <img alt="" src={icon} onError={() => setFailedIcon(icon)} />
        : <span className="wallet-glyph" />}
    </span>
  );
}

WalletIcon.propTypes = { icon: PropTypes.string };

export default function WalletDialog({ wallets, session, connecting, error, connect, cancelConnect, disconnect }) {
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const backButton = useRef(null);
  const walletButtons = useRef(new Map());
  const returnWallet = useRef(null);
  const [selected, setSelected] = useState(null);
  const [copyStatus, setCopyStatus] = useState(null);
  const [copying, setCopying] = useState(false);
  const copyPending = useRef(false);
  const copyRevision = useRef(0);
  const latestSession = useRef(session);
  const mounted = useRef(false);
  latestSession.current = session;
  const account = session?.account;
  const copyFeedback = copyStatus?.session === session && copyStatus?.revision === copyRevision.current
    ? copyStatus.text : "";
  const failed = Boolean(selected && error && !connecting && !account);
  const step = account || failed ? 2 : connecting ? 1 : 0;

  useLayoutEffect(() => {
    const wallet = returnWallet.current;
    returnWallet.current = null;
    if (!dialog.current?.open) return;
    if (failed) {
      backButton.current?.focus();
    } else if (wallet) {
      // Discovery may have replaced the original option. Never target a different wallet.
      (walletButtons.current.get(wallet) ?? closeButton.current)?.focus();
    }
  }, [failed]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      copyRevision.current = copyRevision.current + 1;
    };
  }, []);

  function openDialog() {
    copyRevision.current++;
    setCopyStatus(null);
    dialog.current.showModal();
  }

  async function chooseWallet(wallet) {
    setSelected(wallet);
    if (await connect(wallet)) setSelected(null);
  }

  function backToWallets() {
    returnWallet.current = selected;
    setSelected(null);
  }

  async function copyAddress() {
    if (copyPending.current || !account || !dialog.current?.open) return;
    const attempt = { session, revision: copyRevision.current };
    const isCurrent = () => mounted.current && dialog.current?.open &&
      latestSession.current === attempt.session && copyRevision.current === attempt.revision;
    // 更换会话不能让两个系统剪贴板写入并行；旧结果只解除互斥，不更新新会话提示。
    copyPending.current = true;
    setCopying(true);
    setCopyStatus(null);
    try {
      await navigator.clipboard.writeText(account);
      if (isCurrent()) setCopyStatus({ ...attempt, text: "Address copied." });
    } catch {
      if (isCurrent()) setCopyStatus({ ...attempt, text: "Could not copy the address." });
    } finally {
      copyPending.current = false;
      if (mounted.current) setCopying(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="wallet-trigger"
        aria-haspopup="dialog"
        aria-label={account ? "Connected wallet" : "Connect wallet"}
        onClick={openDialog}
      >
        {account
          ? <span className="wallet-connected-dot" aria-hidden="true" />
          : <span className="wallet-glyph" aria-hidden="true" />}
        {account ? `${account.slice(0, 6)}…${account.slice(-4)}` : connecting ? "Connecting…" : "Connect wallet"}
      </button>
      <dialog ref={dialog} className="wallet-dialog" onClose={() => { cancelConnect(); setSelected(null); }} aria-labelledby="wallet-dialog-title">
        <div className="wallet-dialog-heading">
          <h2 id="wallet-dialog-title">{titles[step]}</h2>
          <form method="dialog">
            <button ref={closeButton} type="submit" className="wallet-dialog-close" aria-label="Close wallet dialog"><span className="wallet-close-glyph" aria-hidden="true" /></button>
          </form>
        </div>
        <ol className="wallet-steps" aria-label="Wallet connection progress">
          {steps.map((label, index) => (
            <li key={label} data-complete={index < step} aria-current={index === step ? "step" : undefined}>
              <span className="wallet-step-dot" aria-hidden="true" />
              {label}
            </li>
          ))}
        </ol>
        {step === 0 && (
          <>
            {!selected && error && <p role="alert" className="wallet-feedback wallet-error">{error}</p>}
            {wallets.length > 0 ? (
              <div className="wallet-options" aria-label="Installed wallets">
                {wallets.map((wallet) => (
                  <button
                    key={wallet.id}
                    ref={node => {
                      if (node) walletButtons.current.set(wallet, node);
                      else walletButtons.current.delete(wallet);
                    }}
                    type="button"
                    className="wallet-option"
                    onClick={() => chooseWallet(wallet)}
                  >
                    <WalletIcon icon={wallet.icon} />
                    <span className="wallet-option-name">{wallet.name}</span>
                    <span className="wallet-option-arrow" aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="wallet-panel wallet-empty">
                <WalletIcon />
                <strong>No browser wallets detected</strong>
                <p>Install or unlock an EVM wallet, then reopen this dialog.</p>
              </div>
            )}
          </>
        )}
        {step === 1 && (
          <div className="wallet-panel" role="status">
            <span className="wallet-approval-icon">
              <WalletIcon icon={selected?.icon} />
              <span className="wallet-spinner" aria-hidden="true" />
            </span>
            <strong>{selected ? `Waiting for ${selected.name}` : "Restoring wallet connection"}</strong>
            <p>{selected ? "Approve the request in your wallet. If the prompt is hidden, open the wallet extension." : "Checking the wallet’s active account and network."}</p>
          </div>
        )}
        {account && (
          <div className="wallet-panel">
            <div role="status" className="wallet-result">
              <span className="wallet-result-icon wallet-result-success" aria-hidden="true">
                <span className="wallet-check-glyph" />
              </span>
              <strong>{session.name} connected</strong>
              <p className="wallet-network">Kite AI Testnet</p>
            </div>
            <code className="wallet-address">{account}</code>
            <div className="wallet-actions">
              <button type="button" className="wallet-quiet-button" onClick={copyAddress} disabled={copying} aria-busy={copying}>Copy address</button>
              <button
                type="button"
                className="wallet-quiet-button"
                onClick={() => {
                  setSelected(null);
                  copyRevision.current++;
                  setCopyStatus(null);
                  disconnect();
                  dialog.current.close();
                }}
              >
                Disconnect
              </button>
              <form method="dialog">
                <button type="submit" className="wallet-trigger">Done</button>
              </form>
            </div>
            {copyFeedback && <p role="status">{copyFeedback}</p>}
          </div>
        )}
        {failed && (
          <div className="wallet-panel">
            <div role="alert" className="wallet-result">
              <span className="wallet-result-icon wallet-result-error" aria-hidden="true">
                <span className="wallet-close-glyph" />
              </span>
              <strong>Could not connect to {selected.name}</strong>
              <p className="wallet-error">{error}</p>
            </div>
            <button ref={backButton} type="button" className="wallet-quiet-button" onClick={backToWallets}>Back to wallets</button>
          </div>
        )}
      </dialog>
    </>
  );
}

WalletDialog.propTypes = {
  wallets: PropTypes.arrayOf(walletShape).isRequired,
  session: PropTypes.shape({ account: PropTypes.string.isRequired, name: PropTypes.string.isRequired }),
  connecting: PropTypes.bool.isRequired,
  error: PropTypes.string.isRequired,
  connect: PropTypes.func.isRequired,
  cancelConnect: PropTypes.func.isRequired,
  disconnect: PropTypes.func.isRequired,
};
