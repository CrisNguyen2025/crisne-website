import { ImageResponse } from 'next/og';
import { BRAND_TOKENS } from '@/lib/design/brand-tokens';
import { prisma } from '@/lib/prisma';
import { sectionsInOrder } from '@/lib/roadmap/sections';

export const alt = 'Topic — CGent';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

function OgCodexMark() {
  return (
    <svg width="38" height="38" viewBox="0 0 128 128" fill="none">
      <defs>
        <linearGradient id="og-topic-bg" x1="18" y1="8" x2="110" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#182238" />
          <stop offset="55%" stopColor="#0B0F1B" />
          <stop offset="100%" stopColor="#05060A" />
        </linearGradient>
        <linearGradient id="og-topic-rim" x1="0" y1="0" x2="128" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#BAE6FD" stopOpacity="0.68" />
          <stop offset="50%" stopColor="#818CF8" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0.38" />
        </linearGradient>
        <linearGradient id="og-topic-glass" x1="22" y1="24" x2="88" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.94" />
          <stop offset="58%" stopColor="#CBD5E1" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#E2E8F0" stopOpacity="0.86" />
        </linearGradient>
      </defs>
      <circle cx="64" cy="64" r="64" fill="url(#og-topic-bg)" />
      <circle cx="64" cy="64" r="62.25" stroke="url(#og-topic-rim)" strokeWidth="3" />
      <path
        d="M 92.47 36.57 A 41 41 0 1 0 92.47 91.43 L 80.95 81.06 A 25.5 25.5 0 1 1 80.95 46.94 Z"
        fill="url(#og-topic-glass)"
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

export default async function TopicOpenGraphImage({
  params,
}: {
  params: Promise<{ topicSlug: string }>;
}) {
  const { topicSlug } = await params;
  const topic = await prisma.roadmap.findUnique({
    where: { slug: topicSlug },
    select: {
      title: true,
      description: true,
      items: { select: { section: true } },
    },
  });

  const title = topic?.title || 'Topic';
  const description = topic?.description || '';
  const lessonCount = topic?.items.length ?? 0;
  const sectionCount = topic
    ? sectionsInOrder(topic.items).filter((s) => s !== null).length
    : 0;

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
            'radial-gradient(circle at 82% 15%, rgba(14, 165, 233, 0.30) 0%, rgba(56, 189, 248, 0.09) 34%, rgba(7, 8, 12, 0) 64%)',
            'radial-gradient(circle at 18% 88%, rgba(99, 102, 241, 0.18) 0%, rgba(7, 8, 12, 0) 54%)',
            'linear-gradient(135deg, #0A101E 0%, #07080C 52%, #0A0A16 100%)',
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
            border: '1.5px solid rgba(125, 211, 252, 0.24)',
            backgroundColor: 'rgba(15, 23, 42, 0.34)',
            padding: '50px 60px',
            overflow: 'hidden',
          }}
        >
          {/* Top-edge specular light hairline */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: '56px',
              width: '740px',
              height: '2px',
              display: 'flex',
              backgroundImage:
                'linear-gradient(90deg, rgba(56, 189, 248, 0) 0%, rgba(186, 230, 253, 0.78) 38%, rgba(129, 140, 248, 0.36) 72%, rgba(129, 140, 248, 0) 100%)',
            }}
          />

          {/* Sculptural Liquid Glass concentric arcs (upper-right) */}
          <svg
            width="520"
            height="520"
            viewBox="0 0 520 520"
            fill="none"
            style={{ position: 'absolute', top: '-120px', right: '-140px' }}
          >
            <circle cx="260" cy="260" r="245" stroke="#38BDF8" strokeOpacity="0.16" strokeWidth="1.5" />
            <circle cx="260" cy="260" r="175" stroke="#818CF8" strokeOpacity="0.13" strokeWidth="1.25" />
            <circle cx="260" cy="260" r="108" stroke="#38BDF8" strokeOpacity="0.10" strokeWidth="1" />
          </svg>

          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <OgCodexMark />
              <span style={{ fontSize: '23px', fontWeight: 700, color: '#F8FAFC' }}>
                CGent
              </span>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '6px 16px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(14, 165, 233, 0.14)',
                  border: '1px solid rgba(56, 189, 248, 0.38)',
                  fontSize: '14px',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  color: '#7DD3FC',
                }}
              >
                TOPIC
              </div>
            </div>
            <span style={{ fontSize: '20px', color: '#94A3B8' }}>crisne.blog</span>
          </div>

          {/* Title & summary */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div
              style={{
                fontSize: '58px',
                fontWeight: 700,
                lineHeight: 1.12,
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

          {/* Footer metadata pills */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1.5px solid rgba(51, 65, 85, 0.55)',
              paddingTop: '24px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '8px 20px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(15, 23, 42, 0.80)',
                  border: '1px solid rgba(56, 189, 248, 0.32)',
                  fontSize: '20px',
                  fontWeight: 600,
                  color: '#E0F2FE',
                }}
              >
                {lessonCount} bài học
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '8px 20px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(15, 23, 42, 0.65)',
                  border: '1px solid rgba(51, 65, 85, 0.85)',
                  fontSize: '20px',
                  fontWeight: 500,
                  color: '#CBD5E1',
                }}
              >
                {sectionCount} mục
              </div>
            </div>
            <span style={{ fontSize: '19px', color: '#64748B' }}>Knowledge Workspace</span>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
