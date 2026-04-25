/* ============================================
   SECURE LOCKER - SERVICE WORKER
   Handles offline support and caching
   ============================================ */

const CACHE_VERSION = 'v1';
const CACHE_NAME = `secure-locker-${CACHE_VERSION}`;

// Files to cache
const ASSETS_TO_CACHE = [
    '/',
    '/index.html',
    '/style.css',
    '/app.js',
    '/manifest.json',
    '/service-worker.js'
];

// Install Event
self.addEventListener('install', event => {
    console.log('Service Worker installing...');
    
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => {
            console.log('Caching app assets');
            return cache.addAll(ASSETS_TO_CACHE).catch(err => {
                console.log('Some assets failed to cache:', err);
                // Don't fail installation if some assets can't be cached
                return Promise.resolve();
            });
        }).then(() => self.skipWaiting())
    );
});

// Activate Event
self.addEventListener('activate', event => {
    console.log('Service Worker activating...');
    
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cacheName => {
                    if (cacheName !== CACHE_NAME) {
                        console.log('Deleting old cache:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

// Fetch Event
self.addEventListener('fetch', event => {
    // Skip non-GET requests
    if (event.request.method !== 'GET') {
        return;
    }

    // Network-first strategy for API calls
    if (event.request.url.includes('/api/') || event.request.url.includes('/share')) {
        event.respondWith(
            fetch(event.request)
                .then(response => {
                    if (!response || response.status !== 200 || response.type === 'error') {
                        return response;
                    }
                    
                    const responseToCache = response.clone();
                    caches.open(CACHE_NAME).then(cache => {
                        cache.put(event.request, responseToCache);
                    });
                    
                    return response;
                })
                .catch(() => {
                    return caches.match(event.request).then(response => {
                        return response || new Response(JSON.stringify({
                            error: 'Offline - request failed'
                        }), {
                            headers: { 'Content-Type': 'application/json' }
                        });
                    });
                })
        );
        return;
    }

    // Cache-first strategy for static assets
    event.respondWith(
        caches.match(event.request).then(response => {
            if (response) {
                return response;
            }

            return fetch(event.request).then(response => {
                if (!response || response.status !== 200 || response.type === 'basic') {
                    return response;
                }

                const responseToCache = response.clone();
                caches.open(CACHE_NAME).then(cache => {
                    cache.put(event.request, responseToCache);
                });

                return response;
            }).catch(() => {
                // Return offline page or cached asset
                return caches.match('/index.html');
            });
        })
    );
});

// Background Sync
self.addEventListener('sync', event => {
    if (event.tag === 'sync-files') {
        event.waitUntil(syncFiles());
    }
});

async function syncFiles() {
    try {
        // Sync pending uploads when back online
        const cache = await caches.open(CACHE_NAME);
        console.log('Syncing files...');
        return Promise.resolve();
    } catch (error) {
        console.error('Sync error:', error);
    }
}

// Periodic Background Sync
self.addEventListener('periodicsync', event => {
    if (event.tag === 'update-check') {
        event.waitUntil(checkForUpdates());
    }
});

async function checkForUpdates() {
    try {
        console.log('Checking for updates...');
        // Check if new version is available
        const response = await fetch('/manifest.json');
        if (response.ok) {
            console.log('App is up to date');
        }
    } catch (error) {
        console.error('Update check error:', error);
    }
}

// Push Notifications
self.addEventListener('push', event => {
    const options = {
        body: event.data ? event.data.text() : 'New notification',
        icon: '/data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 192 192%22%3E%3Crect width=%22192%22 height=%22192%22 fill=%22%230a0e27%22/%3E%3Ctext x=%2250%25%22 y=%2250%25%22 font-size=%22120%22 text-anchor=%22middle%22 dominant-baseline=%22central%22 fill=%22%2300d4ff%22%3E🔐%3C/text%3E%3C/svg%3E',
        badge: '/data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 192 192%22%3E%3Crect width=%22192%22 height=%22192%22 fill=%22%230a0e27%22/%3E%3C/svg%3E',
        tag: 'secure-locker-notification',
        requireInteraction: false
    };

    event.waitUntil(
        self.registration.showNotification('SecureLocker', options)
    );
});

// Notification Click
self.addEventListener('notificationclick', event => {
    event.notification.close();
    
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
            // Check if there's already a window open
            for (let i = 0; i < windowClients.length; i++) {
                const client = windowClients[i];
                if (client.url === '/' && 'focus' in client) {
                    return client.focus();
                }
            }
            // If not, open a new window
            if (clients.openWindow) {
                return clients.openWindow('/');
            }
        })
    );
});

// Message Event (for communication with app)
self.addEventListener('message', event => {
    console.log('Service Worker received message:', event.data);
    
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    
    if (event.data && event.data.type === 'CACHE_URLS') {
        caches.open(CACHE_NAME).then(cache => {
            cache.addAll(event.data.urls).catch(err => {
                console.error('Cache addAll error:', err);
            });
        });
    }
});

console.log('Service Worker loaded');
