import AnalyticsDashboard from "./analytics-dashboard";

// Server shell for the analytics dashboard. The layout enforces the
// analytics:view policy gate; the dashboard itself client-fetches
// GET /api/admin/analytics (skeleton → data / error + retry, no polling).
export default function AdminAnalyticsPage() {
  return <AnalyticsDashboard />;
}
