import { ImageResponse } from 'next/og';
import { BRAND_TOKENS } from '@/lib/design/brand-tokens';
import { prisma } from '@/lib/prisma';
import { readingMinutes } from '@/lib/roadmap/content-utils';

export const alt = 'Lesson — CGent';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

function OgCodexMark() {
  return (
    <svg width="36" height="36" viewBox="0 0 128 128" fill="none">
      <defs>
        <linearGradient id="og-lesson-bg" x1="18" y1="8" x2="110" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B1936" />
          <stop offset="55%" stopColor="#0B0F1B" />
          <stop offset="100%" stopColor="#05060A" />
        </linearGradient>
        <linearGradient id="og-lesson-rim" x1="0" y1="0" x2="128" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C084FC" stopOpacity="0.64" />
          <stop offset="50%" stopColor="#818CF8" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.42" />
        </linearGradient>
        <linearGradient id="og-lesson-glass" x1="22" y1="24" x2="88" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
          <stop offset="58%" stopColor="#CBD5E1" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#E2E8F0" stopOpacity="0.86" />
        </linearGradient>
      </defs>
      <circle cx="64" cy="64" r="64" fill="url(#og-lesson-bg)" />
      <circle cx="64" cy="64" r="62.25" stroke="url(#og-lesson-rim)" strokeWidth="3" />
      <path
        d="M 92.47 36.57 A 41 41 0 1 0 92.47 91.43 L 80.95 81.06 A 25.5 25.5 0 1 1 80.95 46.94 Z"
        fill="url(#og-lesson-glass)"
        stroke="#F8FAFC"
        strokeOpacity="0.52"
        strokeWidth="1.5"
      />
      <path
        d="M 96 59 L 103 68 C 101.6 76.2 97.6 83.2 91.8 88.2 L 85.4 81.8 C 89.4 77.8 92.1 73.2 93.2 68 Z"
        fill="#0284C7"
      />
      <path
        d="M 64 59 H 96 L 103 68 H 73 Z"
        fill="#38BDF8"
        stroke="#E0F2FE"
        strokeOpacity="0.58"
        strokeWidth="1"
      />
    </svg>
  );
}

export default async function LessonOpenGraphImage({
  params,
}: {
  params: Promise<{ lessonSlug: string }>;
}) {
  const { lessonSlug } = await params;
  const lesson = await prisma.roadmapItem.findUnique({
    where: { slug: lessonSlug },
    select: {
      title: true,
      description: true,
      section: true,
      content: true,
      roadmap: { select: { title: true } },
    },
  });

  const topicTitle = lesson?.roadmap.title || 'Knowledge Base';
  const sectionLabel = lesson?.section ? ` · ${lesson.section}` : '';
  const breadcrumb = `${topicTitle}${sectionLabel}`.slice(0, 64);
  const title = lesson?.title || 'Lesson';
  const description = lesson?.description || '';
  const mins = readingMinutes(lesson?.content);

  return new ImageResponse(
    (
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          display: 'flex',
          backgroundColor: BRAND_TOKENS.splashBg,
          backgroundImage: [
            'radial-gradient(circle at 82% 17%, rgba(139, 92, 246, 0.28) 0%, rgba(99, 102, 241, 0.10) 36%, rgba(7, 8, 12, 0) 64%)',
            'radial-gradient(circle at 16% 86%, rgba(14, 165, 233, 0.20) 0%, rgba(7, 8, 12, 0) 56%)',
            'linear-gradient(135deg, #0B0A1A 0%, #07080C 52%, #07101B 100%)',
          ].join(', '),
          color: '#F8FAFC',
          padding: '36px',
        }}
      >
        {/* Architectural dot matrix */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '1200px',
            height: '630px',
            display: 'flex',
            backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.16) 1.25px, transparent 1.25px)',
            backgroundSize: '32px 32px',
            opacity: 0.72,
          }}
        />

        {/* Spectral obsidian glass card */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            borderRadius: '28px',
            border: '1.5px solid rgba(192, 132, 252, 0.24)',
            backgroundColor: 'rgba(15, 23, 42, 0.34)',
            padding: '50px 60px',
            overflow: 'hidden',
          }}
        >
          {/* Top-edge violet-to-cyan specular light hairline */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: '56px',
              width: '740px',
              height: '2px',
              display: 'flex',
              backgroundImage:
                'linear-gradient(90deg, rgba(192, 132, 252, 0) 0%, rgba(221, 214, 254, 0.74) 38%, rgba(56, 189, 248, 0.36) 72%, rgba(56, 189, 248, 0) 100%)',
            }}
          />

          {/* Sculptural Liquid Glass concentric arcs (lower-right) */}
          <svg
            width="500"
            height="500"
            viewBox="0 0 500 500"
            fill="none"
            style={{ position: 'absolute', bottom: '-155px', right: '-140px' }}
          >
            <circle cx="250" cy="250" r="235" stroke="#A78BFA" strokeOpacity="0.16" strokeWidth="1.5" />
            <circle cx="250" cy="250" r="165" stroke="#38BDF8" strokeOpacity="0.13" strokeWidth="1.25" />
            <circle cx="250" cy="250" r="98" stroke="#C084FC" strokeOpacity="0.10" strokeWidth="1" />
          </svg>

          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '8px 20px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(99, 102, 241, 0.14)',
                border: '1px solid rgba(129, 140, 248, 0.38)',
                fontSize: '19px',
                fontWeight: 600,
                color: '#DDD6FE',
              }}
            >
              <div
                style={{
                  width: '9px',
                  height: '9px',
                  borderRadius: '9999px',
                  backgroundColor: '#A78BFA',
                }}
              />
              <span>{breadcrumb}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <OgCodexMark />
              <span style={{ fontSize: '21px', fontWeight: 600, color: '#E2E8F0' }}>
                CGent Lesson
              </span>
            </div>
          </div>

          {/* Title & summary */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div
              style={{
                fontSize: '54px',
                fontWeight: 700,
                lineHeight: 1.15,
                letterSpacing: '-0.02em',
                color: '#F8FAFC',
                maxWidth: '940px',
              }}
            >
              {title}
            </div>
            {description ? (
              <div style={{ fontSize: '25px', lineHeight: 1.45, color: '#CBD5E1', maxWidth: '900px' }}>
                {description.slice(0, 140)}
              </div>
            ) : null}
          </div>

          {/* Footer metadata */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1.5px solid rgba(51, 65, 85, 0.55)',
              paddingTop: '24px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '8px 20px',
                borderRadius: '9999px',
                backgroundColor: 'rgba(15, 23, 42, 0.80)',
                border: '1px solid rgba(129, 140, 248, 0.34)',
                fontSize: '20px',
                fontWeight: 600,
                color: '#E0E7FF',
              }}
            >
              {mins > 0 ? `${mins} phút đọc` : 'CGent'}
            </div>
            <span style={{ fontSize: '20px', color: '#94A3B8' }}>crisne.blog</span>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
