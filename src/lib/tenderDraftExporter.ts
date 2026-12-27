import {
  Company,
  CompanyDirector,
  formatCurrency,
  ProcurementNoticeType,
  TenderComplianceProfile,
  TenderDraftPackage,
  TenderOpportunity,
} from '../types/crm';

export interface DraftLetterheadInput {
  company: Pick<Company, 'name' | 'licenseNumber' | 'region' | 'brandTheme'>;
  profile?: Partial<
    Pick<
      TenderComplianceProfile,
      | 'cipcRegistrationNumber'
      | 'csdNumber'
      | 'csdStatus'
      | 'bbbeeLevel'
      | 'cidbGrade'
      | 'cidbCrsNumber'
      | 'sarsTaxNumber'
      | 'taxClearancePin'
      | 'uifReferenceNumber'
      | 'coidaNumber'
      | 'physicalAddress'
      | 'contactPhone'
      | 'primaryProvince'
      | 'alertEmail'
    >
  > | null;
  directors?: Array<Pick<CompanyDirector, 'fullName' | 'roleTitle' | 'email' | 'phone' | 'idVerified'>>;
  opportunity: Pick<
    TenderOpportunity,
    | 'referenceCode'
    | 'title'
    | 'procuringEntity'
    | 'province'
    | 'category'
    | 'closingDate'
    | 'estimatedValue'
    | 'currency'
    | 'portalUrl'
    | 'enquiryContactName'
    | 'enquiryContactEmail'
    | 'enquiryContactPhone'
    | 'briefingSession'
    | 'briefingSessionDate'
  > & {
    noticeType?: ProcurementNoticeType;
  };
  coverLetter: string;
  technicalMethodology: string;
  pricingScheduleNotes: string;
  riskMitigationPlan?: string;
  complianceChecklist?: TenderDraftPackage['complianceChecklist'];
  humanSubmissionNotice?: string;
  preparedDate?: string;
}

export interface LetterheadMeta {
  companyName: string;
  tagline: string;
  logoUrl: string;
  accentColor: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  registrationLines: Array<{ label: string; value: string }>;
  signatoryName: string;
  signatoryRole: string;
  preparedDate: string;
  noticeLabel: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeAccentHex(color?: string): string {
  const trimmed = (color || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return '#1E3A8A';
}

export function sanitizeSafeImageUrl(url?: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return trimmed;
  return '';
}

export function resolveLetterheadMeta(input: DraftLetterheadInput): LetterheadMeta {
  const { company, profile, directors = [], opportunity } = input;
  const registrationLines: Array<{ label: string; value: string }> = [];

  if (profile?.cipcRegistrationNumber) {
    registrationLines.push({ label: 'CIPC Reg', value: profile.cipcRegistrationNumber });
  } else if (company.licenseNumber) {
    registrationLines.push({ label: 'License / Reg', value: company.licenseNumber });
  }
  if (profile?.csdNumber) {
    registrationLines.push({
      label: 'CSD No',
      value: `${profile.csdNumber}${profile.csdStatus ? ` (${profile.csdStatus})` : ''}`,
    });
  }
  if (profile?.cidbGrade) {
    registrationLines.push({
      label: 'CIDB',
      value: `${profile.cidbGrade}${profile.cidbCrsNumber ? ` · CRS ${profile.cidbCrsNumber}` : ''}`,
    });
  }
  if (profile?.bbbeeLevel) {
    registrationLines.push({ label: 'B-BBEE', value: `Level ${profile.bbbeeLevel}` });
  }
  if (profile?.sarsTaxNumber) {
    registrationLines.push({ label: 'SARS Tax', value: profile.sarsTaxNumber });
  }
  if (profile?.coidaNumber) {
    registrationLines.push({ label: 'COIDA', value: profile.coidaNumber });
  }
  if (profile?.uifReferenceNumber) {
    registrationLines.push({ label: 'UIF', value: profile.uifReferenceNumber });
  }

  const primaryDirector = directors.find((d) => d.idVerified) || directors[0];
  const noticeType = opportunity.noticeType === 'rfq' ? 'rfq' : 'tender';

  return {
    companyName: company.name || 'Contractor Company',
    tagline: company.brandTheme?.tagline || 'Construction, Civil Engineering & Infrastructure Delivery',
    logoUrl: sanitizeSafeImageUrl(company.brandTheme?.logoUrl),
    accentColor: sanitizeAccentHex(company.brandTheme?.primaryColor),
    address: profile?.physicalAddress || `${profile?.primaryProvince || company.region || 'South Africa'}`,
    phone: profile?.contactPhone || primaryDirector?.phone || '',
    email: profile?.alertEmail || primaryDirector?.email || '',
    website: company.brandTheme?.websiteUrl || '',
    registrationLines,
    signatoryName: primaryDirector?.fullName || 'Authorized Representative',
    signatoryRole: primaryDirector?.roleTitle || 'Managing Director',
    preparedDate: input.preparedDate || new Date().toISOString().slice(0, 10),
    noticeLabel: noticeType === 'rfq' ? 'Request for Quotation (RFQ)' : 'Formal Tender Submission',
  };
}

function formatRichParagraphsHtml(rawText: string): string {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return '<p style="margin:0 0 8pt 0;color:#64748b;font-style:italic;">Not yet populated.</p>';
  }

  const lines = trimmed.split(/\r?\n/);
  const parts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      parts.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      if (!inList) {
        parts.push('<ul style="margin:4pt 0 10pt 18pt;padding:0;color:#1e293b;">');
        inList = true;
      }
      parts.push(`<li style="margin:0 0 4pt 0;line-height:1.45;">${escapeHtml(bulletMatch[1])}</li>`);
      continue;
    }

    closeList();
    // Treat short uppercase or numbered phase lines as bold sub-labels
    const isSubheading =
      /^(phase\s+\d+|section\s+\d+|\d+\.\d*\s+[A-Z]|[A-Z][A-Z\s&/()-]{4,48}:?)$/.test(line) &&
      line.length <= 72;
    if (isSubheading) {
      parts.push(
        `<p style="margin:10pt 0 3pt 0;font-weight:700;font-size:10.2pt;color:#0f172a;">${escapeHtml(line)}</p>`,
      );
    } else {
      parts.push(
        `<p style="margin:0 0 7pt 0;line-height:1.5;color:#1e293b;">${escapeHtml(line)}</p>`,
      );
    }
  }
  closeList();

  return parts.join('\n');
}

function safePortalHref(url?: string): string {
  const trimmed = (url || '').trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : 'https://www.etenders.gov.za/';
}

export function buildDraftDocumentHtml(
  input: DraftLetterheadInput,
  options?: { forWord?: boolean; forGoogleDocs?: boolean },
): string {
  const meta = resolveLetterheadMeta(input);
  const { opportunity, profile } = input;
  const estFormatted =
    opportunity.estimatedValue > 0
      ? formatCurrency(opportunity.estimatedValue)
      : 'Schedule of Rates / To Be Quoted';
  const checklist = input.complianceChecklist || [];
  const riskPlan = (input.riskMitigationPlan || '').trim();
  const noticeText =
    input.humanSubmissionNotice ||
    'Human-in-the-loop safeguard: Review all generated SBD disclosures, sign as authorized director/officer, and perform final submission via the official eTenders or buyer portal.';

  const contactBits = [
    meta.address,
    meta.phone ? `Tel: ${meta.phone}` : '',
    meta.email,
    meta.website,
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join(' &nbsp;|&nbsp; ');

  const regTableRows = meta.registrationLines
    .map(
      (item) =>
        `<tr>
          <td style="padding:1.5pt 6pt 1.5pt 0;font-size:8pt;color:#475569;white-space:nowrap;"><strong>${escapeHtml(item.label)}:</strong></td>
          <td style="padding:1.5pt 0;font-size:8pt;color:#0f172a;">${escapeHtml(item.value)}</td>
        </tr>`,
    )
    .join('');

  const logoCell = meta.logoUrl
    ? `<td style="width:62pt;vertical-align:top;padding-right:10pt;">
         <img src="${escapeHtml(meta.logoUrl)}" alt="${escapeHtml(meta.companyName)}" width="54" style="max-width:54pt;max-height:54pt;display:block;border-radius:4pt;" />
       </td>`
    : '';

  const checklistHtml =
    checklist.length > 0
      ? `<h2 style="margin:18pt 0 6pt 0;padding-bottom:3pt;border-bottom:1.5pt solid ${meta.accentColor};font-size:11.5pt;color:${meta.accentColor};text-transform:uppercase;letter-spacing:0.4pt;">
           5. Returnable Documents &amp; SBD Compliance Checklist
         </h2>
         <table style="width:100%;border-collapse:collapse;margin-top:6pt;font-size:9pt;">
           <thead>
             <tr style="background-color:#f1f5f9;">
               <th style="text-align:left;padding:6pt;border:0.75pt solid #cbd5e1;color:#0f172a;width:14%;">Form</th>
               <th style="text-align:left;padding:6pt;border:0.75pt solid #cbd5e1;color:#0f172a;width:28%;">Requirement</th>
               <th style="text-align:left;padding:6pt;border:0.75pt solid #cbd5e1;color:#0f172a;width:16%;">Status</th>
               <th style="text-align:left;padding:6pt;border:0.75pt solid #cbd5e1;color:#0f172a;width:42%;">Notes</th>
             </tr>
           </thead>
           <tbody>
             ${checklist
               .map(
                 (c) => `<tr>
                   <td style="padding:5pt 6pt;border:0.75pt solid #cbd5e1;font-weight:700;color:#0f172a;vertical-align:top;">${escapeHtml(c.formCode)}</td>
                   <td style="padding:5pt 6pt;border:0.75pt solid #cbd5e1;color:#1e293b;vertical-align:top;">${escapeHtml(c.requirement)}</td>
                   <td style="padding:5pt 6pt;border:0.75pt solid #cbd5e1;color:#1e293b;vertical-align:top;">${escapeHtml(c.status)}</td>
                   <td style="padding:5pt 6pt;border:0.75pt solid #cbd5e1;color:#475569;vertical-align:top;">${escapeHtml(c.note)}</td>
                 </tr>`,
               )
               .join('')}
           </tbody>
         </table>`
      : '';

  const riskHtml = riskPlan
    ? `<h2 style="margin:18pt 0 6pt 0;padding-bottom:3pt;border-bottom:1.5pt solid ${meta.accentColor};font-size:11.5pt;color:${meta.accentColor};text-transform:uppercase;letter-spacing:0.4pt;">
         4. Risk Mitigation, Quality &amp; SHEQ Controls
       </h2>
       <div style="font-size:9.8pt;">${formatRichParagraphsHtml(riskPlan)}</div>`
    : '';

  const wordNamespaces = options?.forWord
    ? `xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"`
    : '';

  const docTitle = `${opportunity.referenceCode} — ${meta.companyName} ${meta.noticeLabel}`;
  const portalHref = safePortalHref(opportunity.portalUrl);

  // Google Docs and Word import table-based layouts and inline styles far more faithfully than flexbox/grid.
  return `<!DOCTYPE html>
<html ${wordNamespaces} lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    @page { size: A4; margin: 16mm 16mm 18mm 16mm; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 9.8pt;
      color: #1e293b;
      margin: 0;
      padding: ${options?.forGoogleDocs ? '0' : '22pt 26pt'};
      line-height: 1.45;
      background-color: #ffffff;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <!-- COMPANY LETTERHEAD TOP BAR -->
  <table style="width:100%;border-collapse:collapse;margin-bottom:8pt;">
    <tr>
      <td style="height:5pt;background-color:${meta.accentColor};font-size:1pt;line-height:1pt;">&nbsp;</td>
    </tr>
  </table>

  <!-- COMPANY LETTERHEAD HEADER -->
  <table style="width:100%;border-collapse:collapse;border-bottom:1.5pt solid #cbd5e1;padding-bottom:10pt;margin-bottom:14pt;">
    <tr>
      ${logoCell}
      <td style="vertical-align:top;padding-right:12pt;">
        <div style="font-size:17pt;font-weight:700;color:${meta.accentColor};letter-spacing:-0.2pt;margin:0 0 2pt 0;">
          ${escapeHtml(meta.companyName)}
        </div>
        <div style="font-size:8.6pt;color:#475569;margin:0 0 5pt 0;">
          ${escapeHtml(meta.tagline)}
        </div>
        <div style="font-size:8pt;color:#334155;line-height:1.35;">
          ${contactBits}
        </div>
      </td>
      <td style="width:205pt;vertical-align:top;border-left:1pt solid #e2e8f0;padding-left:12pt;">
        <table style="border-collapse:collapse;width:100%;">
          ${regTableRows || `<tr><td style="font-size:8pt;color:#64748b;">Compliance details pending in Company Profile</td></tr>`}
        </table>
      </td>
    </tr>
  </table>

  <!-- DOCUMENT TITLE & REFERENCE BLOCK -->
  <table style="width:100%;border-collapse:collapse;background-color:#f8fafc;border:0.75pt solid #cbd5e1;margin-bottom:14pt;">
    <tr>
      <td colspan="2" style="padding:8pt 10pt;border-bottom:0.75pt solid #cbd5e1;background-color:${meta.accentColor};color:#ffffff;">
        <div style="font-size:8pt;letter-spacing:0.8pt;text-transform:uppercase;opacity:0.9;">${escapeHtml(meta.noticeLabel)}</div>
        <div style="font-size:12pt;font-weight:700;margin-top:2pt;">${escapeHtml(opportunity.title)}</div>
      </td>
    </tr>
    <tr>
      <td style="width:50%;padding:6pt 10pt;font-size:8.8pt;border-right:0.75pt solid #e2e8f0;vertical-align:top;">
        <strong>To:</strong> ${escapeHtml(opportunity.procuringEntity)}<br />
        <strong>Province:</strong> ${escapeHtml(opportunity.province || 'National')}<br />
        <strong>Category:</strong> ${escapeHtml(opportunity.category || 'Works')}
      </td>
      <td style="width:50%;padding:6pt 10pt;font-size:8.8pt;vertical-align:top;">
        <strong>Reference No:</strong> ${escapeHtml(opportunity.referenceCode)}<br />
        <strong>Closing Date:</strong> ${escapeHtml(opportunity.closingDate || 'TBC')}<br />
        <strong>Estimated Value:</strong> ${escapeHtml(estFormatted)}
      </td>
    </tr>
    <tr>
      <td style="padding:5pt 10pt;font-size:8.3pt;color:#475569;border-top:0.75pt solid #e2e8f0;border-right:0.75pt solid #e2e8f0;">
        <strong>Date Prepared:</strong> ${escapeHtml(meta.preparedDate)}
      </td>
      <td style="padding:5pt 10pt;font-size:8.3pt;color:#475569;border-top:0.75pt solid #e2e8f0;">
        <strong>Submission Portal:</strong> <a href="${escapeHtml(portalHref)}" style="color:${meta.accentColor};text-decoration:underline;">${escapeHtml(portalHref)}</a>
      </td>
    </tr>
    <tr>
      <td style="padding:5pt 10pt;font-size:8.3pt;color:#334155;border-top:0.75pt solid #e2e8f0;border-right:0.75pt solid #e2e8f0;">
        <strong>Briefing Session:</strong> ${
          opportunity.briefingSession
            ? `Yes${opportunity.briefingSessionDate ? ` (${escapeHtml(opportunity.briefingSessionDate)})` : ''}`
            : 'No'
        }
      </td>
      <td style="padding:5pt 10pt;font-size:8.3pt;color:#334155;border-top:0.75pt solid #e2e8f0;">
        <strong>Enquiries:</strong> ${
          [opportunity.enquiryContactName, opportunity.enquiryContactPhone, opportunity.enquiryContactEmail]
            .filter((v): v is string => Boolean(v))
            .map(escapeHtml)
            .join(' · ') || 'See tender document'
        }
      </td>
    </tr>
  </table>

  <!-- SECTION 1: COVER LETTER -->
  <h2 style="margin:14pt 0 6pt 0;padding-bottom:3pt;border-bottom:1.5pt solid ${meta.accentColor};font-size:11.5pt;color:${meta.accentColor};text-transform:uppercase;letter-spacing:0.4pt;">
    1. Executive Cover Letter &amp; Bid Declaration
  </h2>
  <div style="font-size:9.8pt;">
    ${formatRichParagraphsHtml(input.coverLetter)}
  </div>

  <!-- SECTION 2: TECHNICAL METHODOLOGY -->
  <h2 style="margin:18pt 0 6pt 0;padding-bottom:3pt;border-bottom:1.5pt solid ${meta.accentColor};font-size:11.5pt;color:${meta.accentColor};text-transform:uppercase;letter-spacing:0.4pt;">
    2. Technical Methodology &amp; Project Execution Plan
  </h2>
  <div style="font-size:9.8pt;">
    ${formatRichParagraphsHtml(input.technicalMethodology)}
  </div>

  <!-- SECTION 3: PRICING & BOQ NOTES -->
  <h2 style="margin:18pt 0 6pt 0;padding-bottom:3pt;border-bottom:1.5pt solid ${meta.accentColor};font-size:11.5pt;color:${meta.accentColor};text-transform:uppercase;letter-spacing:0.4pt;">
    3. Pricing Schedule &amp; BOQ Notes (ZAR / SI Metric)
  </h2>
  <div style="font-size:9.8pt;">
    ${formatRichParagraphsHtml(input.pricingScheduleNotes)}
  </div>

  ${riskHtml}
  ${checklistHtml}

  <!-- AUTHORIZED SIGNATORY BLOCK -->
  <table style="width:100%;border-collapse:collapse;margin-top:24pt;border-top:1pt solid #cbd5e1;padding-top:10pt;">
    <tr>
      <td style="width:55%;vertical-align:top;padding-top:12pt;padding-right:16pt;">
        <div style="font-size:9pt;font-weight:700;color:#0f172a;margin-bottom:22pt;">
          Authorized Signatory for ${escapeHtml(meta.companyName)}:
        </div>
        <div style="border-bottom:1pt solid #334155;width:85%;margin-bottom:4pt;">&nbsp;</div>
        <div style="font-size:9.2pt;font-weight:700;color:#0f172a;">${escapeHtml(meta.signatoryName)}</div>
        <div style="font-size:8.4pt;color:#475569;">${escapeHtml(meta.signatoryRole)}</div>
        <div style="font-size:8.2pt;color:#64748b;margin-top:4pt;">Date: __________________________</div>
      </td>
      <td style="width:45%;vertical-align:top;padding-top:12pt;">
        <div style="border:1pt dashed #94a3b8;padding:18pt 12pt;text-align:center;color:#64748b;font-size:8pt;background-color:#f8fafc;">
          Official Company Stamp /<br />Digital Signature Block
        </div>
      </td>
    </tr>
  </table>

  <!-- HUMAN REVIEW FOOTER NOTICE -->
  <table style="width:100%;border-collapse:collapse;margin-top:16pt;background-color:#eff6ff;border-left:3pt solid ${meta.accentColor};">
    <tr>
      <td style="padding:7pt 10pt;font-size:8pt;color:#1e3a8a;">
        <strong>Submission Review Notice:</strong> ${escapeHtml(noticeText)}
      </td>
    </tr>
  </table>

  <div style="margin-top:14pt;padding-top:6pt;border-top:0.75pt solid #e2e8f0;font-size:7.6pt;color:#64748b;text-align:center;">
    ${escapeHtml(meta.companyName)}
    ${profile?.cipcRegistrationNumber ? ` &nbsp;|&nbsp; Reg: ${escapeHtml(profile.cipcRegistrationNumber)}` : ''}
    ${profile?.csdNumber ? ` &nbsp;|&nbsp; CSD: ${escapeHtml(profile.csdNumber)}` : ''}
    ${profile?.cidbGrade ? ` &nbsp;|&nbsp; CIDB: ${escapeHtml(profile.cidbGrade)}` : ''}
    &nbsp;|&nbsp; Ref: ${escapeHtml(opportunity.referenceCode)}
  </div>
</body>
</html>`;
}

export function buildDraftPlainText(input: DraftLetterheadInput): string {
  const meta = resolveLetterheadMeta(input);
  const { opportunity } = input;
  const divider = '='.repeat(74);
  const subDivider = '-'.repeat(74);
  const estFormatted =
    opportunity.estimatedValue > 0
      ? formatCurrency(opportunity.estimatedValue)
      : 'Schedule of Rates / To Be Quoted';
  const regLines = meta.registrationLines.map((r) => `${r.label}: ${r.value}`).join(' | ');
  const contactLine = [meta.address, meta.phone ? `Tel: ${meta.phone}` : '', meta.email, meta.website]
    .filter(Boolean)
    .join(' | ');

  const parts: string[] = [
    divider,
    meta.companyName.toUpperCase(),
    meta.tagline,
    contactLine,
    regLines ? regLines : '',
    divider,
    '',
    meta.noticeLabel.toUpperCase(),
    `Reference No:     ${opportunity.referenceCode}`,
    `Title:            ${opportunity.title}`,
    `Procuring Entity: ${opportunity.procuringEntity}`,
    `Province:         ${opportunity.province || 'National'}`,
    `Category:         ${opportunity.category || 'Works'}`,
    `Closing Date:     ${opportunity.closingDate || 'TBC'}`,
    `Briefing Session: ${opportunity.briefingSession ? `Yes${opportunity.briefingSessionDate ? ` (${opportunity.briefingSessionDate})` : ''}` : 'No'}`,
    `Enquiry Contact:  ${[opportunity.enquiryContactName, opportunity.enquiryContactPhone, opportunity.enquiryContactEmail].filter(Boolean).join(' | ') || 'See tender document'}`,
    `Estimated Value:  ${estFormatted}`,
    `Date Prepared:    ${meta.preparedDate}`,
    `Portal Handoff:   ${safePortalHref(opportunity.portalUrl)}`,
    '',
    subDivider,
    '1. EXECUTIVE COVER LETTER & BID DECLARATION',
    subDivider,
    (input.coverLetter || '').trim() || '(Not yet populated)',
    '',
    subDivider,
    '2. TECHNICAL METHODOLOGY & PROJECT EXECUTION PLAN',
    subDivider,
    (input.technicalMethodology || '').trim() || '(Not yet populated)',
    '',
    subDivider,
    '3. PRICING SCHEDULE & BOQ NOTES (ZAR / SI METRIC)',
    subDivider,
    (input.pricingScheduleNotes || '').trim() || '(Not yet populated)',
  ];

  if ((input.riskMitigationPlan || '').trim()) {
    parts.push(
      '',
      subDivider,
      '4. RISK MITIGATION, QUALITY & SHEQ CONTROLS',
      subDivider,
      (input.riskMitigationPlan || '').trim(),
    );
  }

  if (input.complianceChecklist && input.complianceChecklist.length > 0) {
    parts.push(
      '',
      subDivider,
      '5. RETURNABLE DOCUMENTS & SBD COMPLIANCE CHECKLIST',
      subDivider,
      ...input.complianceChecklist.map(
        (c) => `[${c.status}] ${c.formCode} — ${c.requirement}: ${c.note}`,
      ),
    );
  }

  parts.push(
    '',
    subDivider,
    'AUTHORIZED SIGNATORY',
    subDivider,
    `For and on behalf of ${meta.companyName}`,
    '',
    'Signature: ___________________________    Date: ____________________',
    `Name:      ${meta.signatoryName}`,
    `Capacity:  ${meta.signatoryRole}`,
    '',
    divider,
    `NOTICE: ${
      input.humanSubmissionNotice ||
      'Review all generated SBD disclosures, sign as authorized officer, and perform final submission via the official eTenders portal.'
    }`,
    divider,
  );

  return parts.filter((line) => line !== undefined).join('\n');
}

export function sanitizeDraftFilename(
  refCode: string,
  noticeType: ProcurementNoticeType | undefined,
  ext: 'txt' | 'doc' | 'docx' | 'pdf',
): string {
  const safeRef = (refCode || 'DRAFT').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'DRAFT';
  const kind = noticeType === 'rfq' ? 'RFQ_Draft' : 'Bid_Draft';
  return `${safeRef}_${kind}.${ext}`;
}

export function buildDraftTitleForGoogleDocs(
  companyName: string,
  refCode: string,
  noticeType?: ProcurementNoticeType,
): string {
  const kind = noticeType === 'rfq' ? 'RFQ Draft' : 'Tender Bid Draft';
  return `${companyName} — ${refCode} ${kind}`.slice(0, 160);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printDraftWithLetterhead(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1500);
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (win) {
        win.focus();
        win.print();
      }
    } finally {
      cleanup();
    }
  };

  iframe.srcdoc = html;
}
