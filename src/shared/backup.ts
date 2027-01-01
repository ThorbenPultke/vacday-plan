export interface CloudStatus {
  /** expired: the user has to sign in again. */
  state: 'off' | 'connecting' | 'connected' | 'expired';
  clientId: string | null;
  /** What to enter at Google while connecting. */
  code: { userCode: string; url: string } | null;
  lastUpload: string | null;
  /** Backups in Google Drive. */
  files: number;
  failed: boolean;
}

export interface BackupStatus {
  last: { at: string; bytes: number } | null;
  failed: boolean;
  cloud: CloudStatus;
}

/** Names the app that the user has registered at Google. */
export interface CloudConnect {
  clientId: string;
  /** Can be left out to sign in again with the same ID. */
  clientSecret?: string;
}

/** Whether the user should have a look. */
export const needsAttention = ({ failed, cloud }: BackupStatus) =>
  failed || cloud.state === 'expired' || (cloud.state === 'connected' && cloud.failed);

export const CLIENT_ID = /^\d{1,30}-[\da-z]{1,100}\.apps\.googleusercontent\.com$/;
export const CLIENT_SECRET = /^[\w-]{10,100}$/;
