/**
 * Mirror of the `/api/news/cron` entry in `vercel.json` (Vercel Cron always runs in UTC).
 * The UI cannot read `vercel.json`, so keep both in sync; a unit test guards the cron string.
 * Runs once a day at 22:20 UTC = 05:20 Vietnam time (the Hobby plan allows only daily cron jobs
 * and may fire anywhere within that hour); each run pulls only the sources whose interval is due.
 */
export const NEWS_CRON_SCHEDULE = {
  cron: "20 22 * * *",
  label: "Theo giờ từng nguồn (VN), quét bù khi cron chạy trễ. Vercel dự phòng lúc 05:20",
} as const;
