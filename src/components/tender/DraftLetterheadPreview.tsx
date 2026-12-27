import React from 'react';
import {
  DraftLetterheadInput,
  resolveLetterheadMeta,
} from '../../lib/tenderDraftExporter';
import { formatCurrency } from '../../types/crm';

interface DraftLetterheadPreviewProps {
  input: DraftLetterheadInput;
}

function renderFormattedLines(rawText: string) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return (
      <p className="text-xs italic text-slate-400">
        No content entered yet. Switch to Edit Draft or generate an AI draft.
      </p>
    );
  }

  const lines = trimmed.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = (keyPrefix: number) => {
    if (bulletBuffer.length > 0) {
      blocks.push(
        <ul key={`ul-${keyPrefix}`} className="list-disc pl-5 space-y-1 text-xs leading-relaxed text-slate-800 my-1.5">
          {bulletBuffer.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>,
      );
      bulletBuffer = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushBullets(idx);
      return;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      bulletBuffer.push(bulletMatch[1]);
      return;
    }
    flushBullets(idx);
    const isSubheading =
      /^(phase\s+\d+|section\s+\d+|\d+\.\d*\s+[A-Z]|[A-Z][A-Z\s&/()-]{4,48}:?)$/.test(line) &&
      line.length <= 72;
    if (isSubheading) {
      blocks.push(
        <h4 key={`h-${idx}`} className="text-xs font-bold text-slate-900 mt-2.5 mb-0.5">
          {line}
        </h4>,
      );
    } else {
      blocks.push(
        <p key={`p-${idx}`} className="text-xs leading-relaxed text-slate-800 mb-2">
          {line}
        </p>,
      );
    }
  });
  flushBullets(lines.length);

  return <>{blocks}</>;
}

export function DraftLetterheadPreview({ input }: DraftLetterheadPreviewProps) {
  const meta = resolveLetterheadMeta(input);
  const { opportunity } = input;
  const estFormatted =
    opportunity.estimatedValue > 0
      ? formatCurrency(opportunity.estimatedValue)
      : 'Schedule of Rates / To Be Quoted';
  const checklist = input.complianceChecklist || [];
  const riskPlan = (input.riskMitigationPlan || '').trim();
  const safePortal = /^https?:\/\//i.test((opportunity.portalUrl || '').trim())
    ? opportunity.portalUrl.trim()
    : 'https://www.etenders.gov.za/';

  return (
    <div className="bg-white text-slate-900 border border-slate-300 rounded-lg shadow-sm overflow-hidden">
      {/* Accent bar using company brand color */}
      <div className="h-2 w-full" style={{ backgroundColor: meta.accentColor }} />

      <div className="p-5 sm:p-7 space-y-5">
        {/* Letterhead Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b-2 border-slate-200">
          <div className="flex items-start gap-3.5 min-w-0">
            {meta.logoUrl && (
              <img
                src={meta.logoUrl}
                alt={meta.companyName}
                className="w-12 h-12 sm:w-14 sm:h-14 object-contain rounded border border-slate-200 bg-white shrink-0"
              />
            )}
            <div className="min-w-0">
              <h2
                className="text-lg sm:text-xl font-bold tracking-tight leading-snug"
                style={{ color: meta.accentColor }}
              >
                {meta.companyName}
              </h2>
              <p className="text-[11px] text-slate-600 mt-0.5">{meta.tagline}</p>
              <p className="text-[11px] text-slate-700 mt-1.5 leading-snug">
                {[meta.address, meta.phone ? `Tel: ${meta.phone}` : '', meta.email, meta.website]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <div className="sm:border-l sm:border-slate-200 sm:pl-4 text-[11px] space-y-0.5 shrink-0 sm:max-w-[230px]">
            {meta.registrationLines.length > 0 ? (
              meta.registrationLines.map((row) => (
                <div key={row.label} className="flex items-baseline gap-1.5">
                  <span className="font-semibold text-slate-600 whitespace-nowrap">{row.label}:</span>
                  <span className="text-slate-900 break-words">{row.value}</span>
                </div>
              ))
            ) : (
              <span className="text-slate-500 italic">Add registration numbers in Company Profile</span>
            )}
          </div>
        </div>

        {/* Notice & Reference Metadata Card */}
        <div className="border border-slate-300 rounded overflow-hidden">
          <div className="px-4 py-2.5 text-white" style={{ backgroundColor: meta.accentColor }}>
            <div className="text-[10px] uppercase tracking-wider opacity-90">{meta.noticeLabel}</div>
            <div className="text-sm font-bold mt-0.5">{opportunity.title}</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50 text-xs">
            <div className="p-3 space-y-1">
              <div>
                <span className="font-semibold text-slate-600">To: </span>
                <span className="text-slate-900">{opportunity.procuringEntity}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-600">Province: </span>
                <span className="text-slate-900">{opportunity.province || 'National'}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-600">Category: </span>
                <span className="text-slate-900">{opportunity.category || 'Works'}</span>
              </div>
            </div>
            <div className="p-3 space-y-1">
              <div>
                <span className="font-semibold text-slate-600">Reference No: </span>
                <span className="font-mono text-slate-900">{opportunity.referenceCode}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-600">Closing Date: </span>
                <span className="text-slate-900">{opportunity.closingDate || 'TBC'}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-600">Estimated Value: </span>
                <span className="text-slate-900">{estFormatted}</span>
              </div>
            </div>
          </div>
          <div className="px-3 py-1.5 bg-slate-50/70 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-3 text-[11px] text-slate-700">
            <div>
              <strong className="text-slate-700">Briefing Session:</strong>{' '}
              {opportunity.briefingSession
                ? `Yes${opportunity.briefingSessionDate ? ` (${opportunity.briefingSessionDate})` : ''}`
                : 'No'}
            </div>
            <div className="truncate">
              <strong className="text-slate-700">Enquiries:</strong>{' '}
              {[
                opportunity.enquiryContactName,
                opportunity.enquiryContactPhone,
                opportunity.enquiryContactEmail,
              ]
                .filter(Boolean)
                .join(' · ') || 'See tender document'}
            </div>
          </div>
          <div className="px-3 py-1.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span>
              <strong className="text-slate-700">Prepared:</strong> {meta.preparedDate}
            </span>
            <span className="truncate">
              <strong className="text-slate-700">Portal:</strong>{' '}
              <a
                href={safePortal}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
                style={{ color: meta.accentColor }}
              >
                {safePortal}
              </a>
            </span>
          </div>
        </div>

        {/* Section 1 */}
        <section>
          <h3
            className="text-xs font-bold uppercase tracking-wide pb-1 border-b-2 mb-2"
            style={{ color: meta.accentColor, borderColor: meta.accentColor }}
          >
            1. Executive Cover Letter &amp; Bid Declaration
          </h3>
          {renderFormattedLines(input.coverLetter)}
        </section>

        {/* Section 2 */}
        <section>
          <h3
            className="text-xs font-bold uppercase tracking-wide pb-1 border-b-2 mb-2"
            style={{ color: meta.accentColor, borderColor: meta.accentColor }}
          >
            2. Technical Methodology &amp; Project Execution Plan
          </h3>
          {renderFormattedLines(input.technicalMethodology)}
        </section>

        {/* Section 3 */}
        <section>
          <h3
            className="text-xs font-bold uppercase tracking-wide pb-1 border-b-2 mb-2"
            style={{ color: meta.accentColor, borderColor: meta.accentColor }}
          >
            3. Pricing Schedule &amp; BOQ Notes (ZAR / SI Metric)
          </h3>
          {renderFormattedLines(input.pricingScheduleNotes)}
        </section>

        {/* Section 4 */}
        {riskPlan && (
          <section>
            <h3
              className="text-xs font-bold uppercase tracking-wide pb-1 border-b-2 mb-2"
              style={{ color: meta.accentColor, borderColor: meta.accentColor }}
            >
              4. Risk Mitigation, Quality &amp; SHEQ Controls
            </h3>
            {renderFormattedLines(riskPlan)}
          </section>
        )}

        {/* Section 5 */}
        {checklist.length > 0 && (
          <section>
            <h3
              className="text-xs font-bold uppercase tracking-wide pb-1 border-b-2 mb-2"
              style={{ color: meta.accentColor, borderColor: meta.accentColor }}
            >
              5. Returnable Documents &amp; SBD Compliance Checklist
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="text-left px-2.5 py-1.5 border border-slate-300 font-semibold">Form</th>
                    <th className="text-left px-2.5 py-1.5 border border-slate-300 font-semibold">Requirement</th>
                    <th className="text-left px-2.5 py-1.5 border border-slate-300 font-semibold">Status</th>
                    <th className="text-left px-2.5 py-1.5 border border-slate-300 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {checklist.map((item, idx) => (
                    <tr key={idx}>
                      <td className="px-2.5 py-1.5 border border-slate-300 font-mono font-semibold whitespace-nowrap align-top">
                        {item.formCode}
                      </td>
                      <td className="px-2.5 py-1.5 border border-slate-300 align-top">{item.requirement}</td>
                      <td className="px-2.5 py-1.5 border border-slate-300 whitespace-nowrap align-top">
                        {item.status}
                      </td>
                      <td className="px-2.5 py-1.5 border border-slate-300 text-slate-600 align-top">
                        {item.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Signatory Block */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-300">
          <div>
            <p className="text-xs font-semibold text-slate-800 mb-7">
              Authorized Signatory for {meta.companyName}:
            </p>
            <div className="border-b border-slate-700 w-4/5 mb-1.5" />
            <p className="text-xs font-bold text-slate-900">{meta.signatoryName}</p>
            <p className="text-[11px] text-slate-600">{meta.signatoryRole}</p>
            <p className="text-[11px] text-slate-500 mt-1">Date: ______________________</p>
          </div>
          <div className="flex items-center justify-center border border-dashed border-slate-300 rounded bg-slate-50 p-4 text-center text-[11px] text-slate-500">
            Official Company Stamp /<br />Digital Signature Block
          </div>
        </div>

        {/* Footer */}
        <div className="pt-2 border-t border-slate-200 text-center text-[10px] text-slate-500">
          {[
            meta.companyName,
            input.profile?.cipcRegistrationNumber ? `Reg: ${input.profile.cipcRegistrationNumber}` : '',
            input.profile?.csdNumber ? `CSD: ${input.profile.csdNumber}` : '',
            input.profile?.cidbGrade ? `CIDB: ${input.profile.cidbGrade}` : '',
            `Ref: ${opportunity.referenceCode}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
    </div>
  );
}
