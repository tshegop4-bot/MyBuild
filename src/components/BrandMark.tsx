import React, { useState } from 'react';

interface BrandMarkProps {
  className?: string;
  inverted?: boolean;
  logoUrl?: string;
  alt?: string;
}

export function BrandMark({
  className = 'w-7 h-7',
  inverted = false,
  logoUrl,
  alt = 'Company logo',
}: BrandMarkProps) {
  const [logoFailed, setLogoFailed] = useState(false);

  if (logoUrl && !logoFailed) {
    return (
      <img
        src={logoUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setLogoFailed(true)}
        className={`${className} object-contain rounded-sm shrink-0`}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Architectural building leaf mark colored by active company theme */}
      <path
        d="M17.5 4C10.5 7.5 6 14 6 22C6 26.5 8 30 11.5 31.8V18.5L17.5 14V4Z"
        style={{ fill: inverted ? 'var(--bnb-secondary, #7BC142)' : 'var(--bnb-secondary, #5EA329)' }}
      />
      <path
        d="M13.5 32.3V19.2L19.5 14.8V32.5C17.4 32.8 15.3 32.7 13.5 32.3Z"
        style={{ fill: inverted ? 'var(--bnb-primary-dark, #4E8C38)' : 'var(--bnb-primary, #26532B)' }}
      />
      <path
        d="M21.5 12.2L27.5 16.5V31.2C25.7 31.9 23.6 32.4 21.5 32.5V12.2Z"
        style={{ fill: inverted ? 'var(--bnb-secondary, #A4D46E)' : 'var(--bnb-primary, #3C7A33)', opacity: 0.82 }}
      />
      <path
        d="M29.5 19.5L31.5 21V28.2C30.9 29.1 30.2 29.9 29.5 30.5V19.5Z"
        style={{ fill: inverted ? 'var(--bnb-secondary, #6AA83E)' : 'var(--bnb-secondary, #74B23A)', opacity: 0.9 }}
      />
      <path
        d="M4.5 32.5H32"
        stroke={inverted ? '#94A396' : '#1E3A21'}
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.4"
      />
    </svg>
  );
}
