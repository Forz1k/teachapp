// Viewer art: volley26-v4-official
// Viewer font delivery: gateway-icon-path
// Static admin revision: coach-photo-consent-v1
const VERSION = 'v12.9.2';
const PREFIX = `teachapp:${self.registration.scope}:`;
const CACHE = PREFIX + VERSION;
// Static revision: volley26-v7-isolated-roster-hd. Install replaces every precached asset with cache:'reload'.
// Keep the version-key contract used by coach update diagnostics; the fan worker has its own revision.

/* Всё, что нужно для запуска. Пути относительные — работает и на GitHub Pages из подпапки. */
const PRECACHE = [
  './css/public-volley26-fx-runtime-v7.css',
  './',
  './index.html',
  './fan-sw.js','./live/fan-sw.js','./fan-viewer.webmanifest','./live/fan-viewer.webmanifest','./icons/fan-pwa-192.png','./icons/fan-pwa-512.png','./js/public-viewer-pwa.js',
  './icons/volley26-streak-frame.svg','./icons/volley26-mvp-frame.svg','./icons/volley26-ace-frame.svg','./icons/volley26-attack-frame.svg','./icons/volley26-block-frame.svg','./live/index.html','./css/public-spectator.css','./js/public-spectator.js','./js/player-publication-client.js','./js/public-match-identity.js','./icons/spectator-court.webp','./icons/match-huddle.webp','./icons/match-huddle-mobile.webp','./js/public-arena-replay.js','./icons/fan-brand.svg','./icons/fan-crest.svg','./css/public-matchday.css','./js/public-matchday.js','./css/public-portal.css','./js/public-view.js','./js/live-commentary-lines.js','./js/public-fan.js','./js/public-fan-card.js','./js/public-prediction.js','./js/public-portal.js','./js/public-archive.js','./js/public-archive-tournaments.js','./js/public-media.js','./js/public-media-drafts.js','./js/match-story.js','./js/screens/match-story.js','./js/coach-portraits.js','./js/screens/coach-portraits.js','./js/public-player-preview.js','./js/screens/public-player-preview.js','./js/screens/public-media.js','./js/firebase-portal.js','./js/portal-session-storage.js','./js/public-publisher.js','./js/screens/public-portal.js',
  './live/obs.html','./css/public-obs-score.css','./js/public-obs-score.js',
  './css/public-volley26-redesign.css','./css/public-volley26-polish-v7.css','./css/public-volley26-lineup-v6.css','./css/public-volley26-club-v5.css','./css/public-volley26-broadcast-v5.css','./icons/volley26-v5-speed.svg','./icons/volley26-v5-block.svg','./icons/volley26-v5-arc.svg','./icons/volley26-v5-flame.svg','./css/public-match-analytics.css','./css/public-match-court.css','./css/public-match-scoreboard.css',
  './js/public-match-analytics.js','./js/public-live-insight.js','./js/public-court-data.js','./js/public-match-court.js','./js/public-audience.js','./js/public-match-scoreboard.js',
  './manifest.webmanifest',
  './css/coach-studio-v5-core.css','./css/coach-studio-v5-roster.css','./css/coach-studio-v5-training.css','./css/coach-studio-v5-workspaces.css','./css/coach-studio-v5-analysis.css',
  './css/app.css',
  './css/design.css','./css/next.css','./css/coach-cabinet.css','./css/coach-live.css','./js/motion.js',
  './js/design.js','./js/assistant.js','./js/screens/assistant.js',
  './js/dashboard.js','./js/dashboard-preferences.js','./js/competition-center.js','./js/screens/competition-center.js',
  './js/attention.js',
  './js/school-tools.js',
  './js/screens/school-tools.js',
  './js/screens/attention.js',
  './js/device-trust.js','./js/screens/trusted-devices.js','./js/privacy-shield.js','./js/vault-owner-lifecycle.js',
  './js/app.js','./js/storage-bootstrap.js','./js/encrypted-storage.js','./js/vault-cipher.js','./js/vault-snapshot-transaction.js','./js/sync-credential-storage.js','./js/search.js','./js/screens/search.js',
  './js/version.js','./js/rollout-policy.js','./js/update-diagnostics.js',
  './js/delta-anchor.js','./js/db.js',
  './js/backup.js',
  './js/sync.js','./js/sync-pairing.js','./js/personal-sync.js','./js/device-invite.js','./js/auto-sync.js',
  './js/screens/sync.js','./js/account-overview.js','./js/screens/account.js','./js/teachapp-id-config.js','./js/account-login.js','./js/account-runtime.js','./js/tid-sync.js',
  './js/tid-v2-delta.js',
  './js/tid-v2-recovery.js',
  './js/tid-v2-client.js',
  './js/tid-v2-wire.js',
  './js/tid-v2-backup-wire.js',
  './js/tid-v2-backup.js',
  './js/tid-v2-storage.js',
  './js/tid-v2-runtime.js','./js/account-pairing.js','./js/platform-client.js','./js/screens/teachapp-id.js',
  './js/store.js','./js/journal-commands.js',
  './js/model.js',
  './js/health.js',
  './js/assessment.js','./js/attendance-index.js',
  './js/norm-import.js',
  './js/screens/norm-batch.js',
  './js/screens/session.js',
  './js/team-generator.js',
  './js/screens/team-generator.js',
  './js/coach.js','./js/coach-analytics.js','./js/training-dynamics.js','./js/screens/training-dynamics.js','./js/coach-opponents.js','./js/screens/coach-opponents.js','./js/media-studio.js','./js/screens/studio.js',
  './js/workbench.js','./js/work-scope.js','./js/methodical.js','./js/portable-library.js','./js/library-materials.js','./js/student-goals.js','./js/norm-retakes.js','./js/teacher-portfolio.js','./js/screens/teacher-portfolio.js',
  './js/tournaments.js',
  './js/screens/tournaments.js',
  './js/work-calendar.js',
  './js/screens/work-calendar.js','./js/reminder-controller.js',
  './js/school-archive.js',
  './js/screens/school-archive.js',
  './js/screens/library.js','./js/screens/methodical.js',
  './js/coach-tests.js',
  './js/coach-goals.js',
  './js/tactics.js',
  './js/documents.js','./js/document-presets.js',
  './js/resources.js',
  './js/grade-history.js',
  './js/selective-backup.js',
  './js/screens/selective-backup.js',
  './js/screens/grade-history.js',
  './js/screens/resources.js',
  './js/screens/documents.js',
  './js/screens/tactics.js',
  './js/screens/coach-goals.js',
  './js/coach-season.js',
  './js/season-plan.js',
  './js/screens/season-plan.js',
  './js/screens/coach-season.js',
  './js/screens/coach-tests.js',
  './js/volleypoint-pdf.js',
  './js/volleypoint-import.js','./js/volleypoint-time.js',
  './js/screens/volleypoint-import.js',
  './js/volleyball.js',
  './js/match-protocol.js','./js/live-shortcuts.js','./js/match-setup-draft.js','./js/match-rules.js','./js/match-transfer.js','./js/match-capture.js','./js/video-review.js','./js/video-clip.js','./js/screens/video-review.js',
  './js/match-tactics.js','./js/teach-ai.js','./js/teach-ai-scout.js','./js/teach-ai-cloud.js','./js/teach-ai-cloud-config.js','./js/screens/teach-ai.js','./js/lineup-analysis.js','./js/screens/lineup-analysis.js','./js/match-history.js','./js/screens/match-history.js',
  './js/screens/match-tactics.js',
  './js/screens/match-protocol.js','./js/player-match-review.js',
  './js/screens/lineup-picker.js',
  './js/screens/volleyball.js',
  './js/privacy.js','./js/backup-verify.js','./js/migration-preflight.js','./js/vault-layout.js','./js/device-checkpoint-migration.js',
  './js/retention.js',
  './js/analytics.js','./js/school-analytics-core.js','./js/school-review.js',
  './js/screens/analytics.js','./js/screens/school-review.js',
  './js/training-catalog-data.js','./js/training-studio.js','./js/screens/training-studio.js',
  './js/screens/coach.js','./js/coach-studio.js','./js/screens/coach-studio.js','./css/coach-studio.css','./css/coach-studio-tokens.css','./js/coach-studio-design.js',
  './js/screens/norms.js',
  './js/screens/health.js',
  './js/ui.js',
  './js/export.js','./js/ktp-docx.js','./js/ktp-history.js','./js/lesson-alternatives.js','./js/court-time.js','./js/journal-filters.js',
  './js/demo.js',
  './js/screens/classes.js',
  './js/screens/today.js',
  './js/screens/journal.js',
  './js/screens/participation.js',
  './js/screens/exemptions.js',
  './js/screens/lesson.js',
  './js/screens/schedule.js',
  './js/screens/ktp.js',
  './js/screens/settings.js',
  './vendor/xlsx.full.min.js',
  './icons/brand.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];
// ONLINE_ONLY declares release artifacts, not CacheStorage dependencies.
// These entries must never be precached or served by the offline shell.
const ONLINE_ONLY = [
  './live/admin/index.html','./css/public-admin.css','./css/public-admin-tournaments.css',
  './js/public-admin.js','./js/public-admin-service.js','./js/public-admin-tournaments.js','./js/public-tournament-edit.js',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE.map(path => new Request(new URL(path,self.registration.scope), {cache:'reload'})));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    for (const key of keys) {
      if (key === CACHE) continue;
      // Старые версии использовали имя без scope. Проверяем принадлежность по адресу index.html.
      if (key.startsWith(PREFIX) || (/^teachapp-v\d+\.\d+\.\d+$/.test(key)
          && await (await caches.open(key)).match(new URL('index.html',self.registration.scope).href))) {
        await caches.delete(key);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const path=new URL(request.url).pathname,scopePath=new URL(self.registration.scope).pathname;
  // Do not substitute the teacher app or an offline shell for an owner login.
  if(path===scopePath+'live/admin'||path.startsWith(scopePath+'live/admin/')||
     request.mode==='navigate'&&path===scopePath+'live/obs.html')return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const base=scopePath;
    const publicPage=path===base+'live/'||path===base+'live/index.html'||path===base+'live';
    const key = request.mode === 'navigate' ? new URL(publicPage?'live/index.html':'index.html',self.registration.scope).href : request;
    const cached = await cache.match(key,{ignoreSearch:true});
    if (cached) {
      // Pages redirects index.html to its directory URL. Cache.addAll follows
      // that redirect, but WebKit rejects a redirected Response supplied to a
      // navigation with redirect mode manual. Only reconstruct same-scope
      // canonical HTML; retain status, body and all headers (including CSP).
      if (request.mode === 'navigate' && cached.redirected) {
        const canonical = new URL(publicPage?'live/':'./',self.registration.scope).href;
        if (cached.url!==canonical || !cached.ok || !/^text\/html(?:;|$)/i.test(cached.headers.get('Content-Type')||'')) return new Response('',{status:503});
        return new Response(cached.body,{status:cached.status,statusText:cached.statusText,headers:cached.headers});
      }
      return cached;
    }
    try { return await fetch(request); }
    catch { return new Response('',{status:503}); }
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') event.waitUntil(self.skipWaiting());
});

self.addEventListener('notificationclick',event=>{
 if(event.notification.tag!=='teachapp-calendar-reminders')return;
 event.notification.close();
 event.waitUntil((async()=>{
  const target=new URL('index.html',self.registration.scope),root=new URL(self.registration.scope);
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=windows.find(c=>{const u=new URL(c.url);return u.origin===target.origin&&(u.pathname===target.pathname||u.pathname===root.pathname);});
  if(existing?.focus)return existing.focus();
  if(self.clients.openWindow)return self.clients.openWindow(target.href);
 })());
});
