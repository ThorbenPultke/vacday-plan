import { useEffect, useState } from 'preact/hooks';
import { CLIENT_ID, CLIENT_SECRET, type BackupStatus } from '../shared/backup.ts';
import { api } from './api.ts';
import { t, time } from './i18n.ts';

const HELP = 'https://github.com/ThorbenPultke/vacday-plan#backups-in-google-drive';

export function BackupPanel() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [working, setWorking] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    // Connecting and uploading go on in the server.
    const refresh = async () => {
      try {
        const next = await api.backup();
        if (closed) return;
        setStatus(next);
        setUnreachable(false);
      } catch {
        if (!closed) setUnreachable(true);
      }
      if (!closed) timer = setTimeout(() => void refresh(), 3000);
    };
    void refresh();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, []);

  async function run(work: () => Promise<BackupStatus>) {
    setWorking(true);
    try {
      setStatus(await work());
      setUnreachable(false);
    } catch {
      setUnreachable(true);
    }
    setWorking(false);
  }

  const offline = unreachable && (
    <p class="error" role="alert">
      {t.offline}
    </p>
  );
  if (!status) return <div class="form cloud">{offline}</div>;

  const { last, failed, cloud } = status;
  const { state, code, lastUpload } = cloud;
  const id = clientId || (cloud.clientId ?? '');
  // Google shows the secret only once, so the server still knows it when the sign-in has expired.
  const secretKept = state === 'expired' && id === cloud.clientId;
  const complete =
    CLIENT_ID.test(id) && (clientSecret ? CLIENT_SECRET.test(clientSecret) : secretKept);

  let problem = '';
  if (state === 'expired') problem = t.cloudExpired;
  else if (cloud.failed && state !== 'connected') problem = t.cloudConnectFailed;
  else if (cloud.failed) problem = lastUpload ? t.cloudUploadFailed : t.cloudFirstUploadFailed;

  const disconnect = (
    <button type="button" disabled={working} onClick={() => void run(api.disconnectGoogle)}>
      {state === 'connecting' ? t.cancel : t.cloudDisconnect}
    </button>
  );

  return (
    <div class="form">
      {offline}
      <section class="cloud">
        <div>
          <p>{last ? t.lastBackup(time(last.at)) : t.noBackup}</p>
          <small>{t.backupHint}</small>
        </div>
        {failed && (
          <p class="error" role="alert">
            {t.backupFailed}
          </p>
        )}
        <button type="button" disabled={working} onClick={() => void run(api.backUpNow)}>
          {t.backupNow}
        </button>
      </section>
      <section class="cloud">
        <div>
          <h3>Google Drive</h3>
          {state === 'connected' ? (
            <p>
              {t.cloudFiles(cloud.files)}
              {lastUpload && ` · ${time(lastUpload)}`}
            </p>
          ) : (
            <small>{t.cloudHint}</small>
          )}
        </div>
        {problem && (
          <p class="error" role="alert">
            {problem}
          </p>
        )}
        {code && (
          <div>
            <p>{t.cloudCode}</p>
            <p class="code">{code.userCode}</p>
            <a class="button primary" href={code.url} target="_blank" rel="noreferrer">
              {t.cloudOpen}
            </a>
          </div>
        )}
        {(state === 'off' || state === 'expired') && (
          <>
            <label class="field">
              {t.cloudClientId}
              <input
                value={id}
                placeholder="0000-xxxx.apps.googleusercontent.com"
                autocomplete="off"
                autocapitalize="none"
                spellcheck={false}
                onInput={(event) => setClientId(event.currentTarget.value.trim())}
              />
            </label>
            <label class="field">
              {t.cloudClientSecret}
              <input
                value={clientSecret}
                placeholder={secretKept ? t.cloudSecretKept : 'GOCSPX-…'}
                autocomplete="off"
                autocapitalize="none"
                spellcheck={false}
                onInput={(event) => setClientSecret(event.currentTarget.value.trim())}
              />
            </label>
            <a href={HELP} target="_blank" rel="noreferrer">
              {t.cloudHelp}
            </a>
            <button
              type="button"
              class="primary"
              disabled={working || !complete}
              onClick={() =>
                void run(async () => {
                  const next = await api.connectGoogle({
                    clientId: id,
                    ...(clientSecret && { clientSecret }),
                  });
                  if (next.cloud.state === 'connecting') setClientSecret('');
                  return next;
                })
              }
            >
              {t.cloudConnect}
            </button>
          </>
        )}
        {state !== 'off' && disconnect}
      </section>
    </div>
  );
}
