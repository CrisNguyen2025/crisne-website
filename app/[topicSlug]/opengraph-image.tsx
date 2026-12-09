import { ImageResponse } from 'next/og';
import { BRAND_TOKENS } from '@/lib/design/brand-tokens';
import { prisma } from '@/lib/prisma';
import { sectionsInOrder } from '@/lib/roadmap/sections';

export const alt = 'Topic — CGent';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

function OgCodexMark() {
  return (
    <svg width="36" height="36" viewBox="0 0 128 128" fill="none">
      <circle cx="64" cy="64" r="64" fill="#0B0F1A" />
      <circle cx="64" cy="64" r="62.5" stroke="#38BDF8" strokeOpacity="0.38" strokeWidth="3" />
      <path
        d="M 92.47 36.57 A 41 41 0 1 0 92.47 91.43 L 80.95 81.06 A 25.5 25.5 0 1 1 80.95 46.94 Z"
        fill="#E2E8F0"
      />
      <path
        d="M 96 59 L 103 68 C 101.6 76.2 97.6 83.2 91.8 88.2 L 85.4 81.8 C 89.4 77.8 92.1 73.2 93.2 68 Z"
        fill="#0284C7"
      />
      <path d="M 64 59 H 96 L 103 68 H 73 Z" fill="#38BDF8" />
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
          width: '100%',
          height: '100%',
          display: 'flex',
          backgroundColor: BRAND_TOKENS.splashBg,
          backgroundImage:
            'radial-gradient(circle at 82% 16%, rgba(14, 165, 233, 0.22) 0%, rgba(7, 8, 12, 0) 48%)',
          color: '#F8FAFC',
          padding: '36px',
        }}
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            borderRadius: '28px',
            border: '1.5px solid #1E293B',
            padding: '52px 60px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <OgCodexMark />
              <span style={{ fontSize: '22px', fontWeight: 700, color: '#F8FAFC' }}>
                CGent · Knowledge Base
              </span>
            </div>
            <span style={{ fontSize: '20px', color: '#64748B' }}>crisne.blog</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div
              style={{
                fontSize: '60px',
                fontWeight: 700,
                lineHeight: 1.12,
                letterSpacing: '-0.02em',
                color: '#F8FAFC',
              }}
            >
              {title}
            </div>
            {description ? (
              <div style={{ fontSize: '26px', lineHeight: 1.45, color: '#94A3B8', maxWidth: '940px' }}>
                {description.slice(0, 140)}
              </div>
            ) : null}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1.5px solid #1E293B',
              paddingTop: '24px',
              fontSize: '22px',
              color: '#94A3B8',
            }}
          >
            <span style={{ display: 'flex', color: '#E2E8F0', fontWeight: 600 }}>
              {lessonCount} bài học
            </span>
            <span style={{ display: 'flex' }}>{sectionCount} mục</span>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
