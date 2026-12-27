export type GoogleDocExportFormat = 'txt' | 'docx' | 'pdf';

export interface LinkedGoogleDoc {
  fileId: string;
  name: string;
  webViewLink: string;
  updatedAt: string;
}

export class GoogleWorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GoogleWorkspaceAuthError';
    this.status = status;
  }
}

const EXPORT_MIME_MAP: Record<GoogleDocExportFormat, string> = {
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

function buildMultipartBody(
  metadata: Record<string, unknown>,
  htmlContent: string,
): { body: Blob; contentType: string } {
  const boundary = `bnb_gdoc_${Math.random().toString(36).slice(2, 12)}`;
  const delimiter = `--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const metadataPart =
    `${delimiter}` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n`;

  const mediaHeader =
    `${delimiter}` +
    `Content-Type: text/html; charset=UTF-8\r\n\r\n`;

  const body = new Blob([metadataPart, mediaHeader, htmlContent, closeDelimiter], {
    type: `multipart/related; boundary=${boundary}`,
  });

  return {
    body,
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

async function handleDriveError(res: Response, fallbackMessage: string): Promise<never> {
  let detail = '';
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    detail = json.error?.message || '';
  } catch {
    // ignore non-JSON body
  }

  if (res.status === 401 || res.status === 403) {
    throw new GoogleWorkspaceAuthError(
      detail || 'Your Google Docs connection expired or needs permission. Please reconnect and try again.',
      res.status,
    );
  }

  throw new Error(detail || `${fallbackMessage} (HTTP ${res.status})`);
}

function toLinkedGoogleDoc(
  data: { id?: string; name?: string; webViewLink?: string },
  fallbackTitle: string,
): LinkedGoogleDoc {
  if (!data.id) {
    throw new Error('Google Drive did not return a document ID.');
  }
  const safeLink =
    data.webViewLink && /^https?:\/\//i.test(data.webViewLink)
      ? data.webViewLink
      : `https://docs.google.com/document/d/${encodeURIComponent(data.id)}/edit`;

  return {
    fileId: data.id,
    name: data.name || fallbackTitle,
    webViewLink: safeLink,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Uploads formatted company-letterhead HTML to Google Drive and converts it into
 * a native editable Google Doc.
 */
export async function createGoogleDocFromDraft(
  accessToken: string,
  params: { title: string; html: string },
): Promise<LinkedGoogleDoc> {
  const { body, contentType } = buildMultipartBody(
    {
      name: params.title,
      mimeType: 'application/vnd.google-apps.document',
    },
    params.html,
  );

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,mimeType',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': contentType,
      },
      body,
    },
  );

  if (!res.ok) {
    return handleDriveError(res, 'Failed to create Google Doc');
  }

  const data = (await res.json()) as { id?: string; name?: string; webViewLink?: string };
  return toLinkedGoogleDoc(data, params.title);
}

/**
 * Replaces the contents of an existing Google Doc created by this app.
 * Callers must show an explicit user confirmation dialog before invoking.
 */
export async function updateGoogleDocFromDraft(
  accessToken: string,
  params: { fileId: string; title: string; html: string },
): Promise<LinkedGoogleDoc> {
  const { body, contentType } = buildMultipartBody(
    {
      name: params.title,
      mimeType: 'application/vnd.google-apps.document',
    },
    params.html,
  );

  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(params.fileId)}?uploadType=multipart&fields=id,name,webViewLink,mimeType`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': contentType,
      },
      body,
    },
  );

  if (!res.ok) {
    return handleDriveError(res, 'Failed to update Google Doc');
  }

  const data = (await res.json()) as { id?: string; name?: string; webViewLink?: string };
  return toLinkedGoogleDoc(data, params.title);
}

/**
 * Exports a Google Doc directly via Drive v3 into TXT, Word (.docx), or PDF.
 */
export async function exportGoogleDoc(
  accessToken: string,
  fileId: string,
  format: GoogleDocExportFormat,
): Promise<Blob> {
  const mimeType = EXPORT_MIME_MAP[format];
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(mimeType)}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    return handleDriveError(res, `Failed to export Google Doc as ${format.toUpperCase()}`);
  }

  return res.blob();
}
