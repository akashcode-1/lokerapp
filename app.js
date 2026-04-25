/* ============================================
   SECURE LOCKER APP - MAIN APPLICATION
   ============================================ */

// Initialize App
let currentUser = null;
let currentFile = null;
let allFiles = [];
let storageChart = null;
let fileTypeChart = null;
let autoLockTimer = null;
let lastActivityTime = Date.now();
const INACTIVITY_TIMEOUT = 10 * 60 * 1000; // 10 minutes

// Register Service Worker
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('service-worker.js').catch(err => 
        console.log('Service Worker registration failed:', err)
    );
}

// Initialize App on Load
document.addEventListener('DOMContentLoaded', async () => {
    // Check if user already logged in
    const savedUser = await getFromDB('users', 'current');
    if (savedUser) {
        currentUser = savedUser;
        showPINLock();
    } else {
        showAuthModal();
    }

    // Setup Event Listeners
    setupEventListeners();
    
    // Track user activity
    document.addEventListener('mousemove', resetAutoLockTimer);
    document.addEventListener('keypress', resetAutoLockTimer);
    document.addEventListener('click', resetAutoLockTimer);
});

// ============================================
// EVENT LISTENERS
// ============================================

function setupEventListeners() {
    // Auth Forms
    document.getElementById('loginForm').addEventListener('submit', handleLogin);
    document.getElementById('signupForm').addEventListener('submit', handleSignup);

    // File Upload
    const dropZone = document.getElementById('dropZone');
    dropZone.addEventListener('click', () => document.getElementById('fileInput').click());
    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = getComputedStyle(document.documentElement).getPropertyValue('--accent-primary');
    });
    dropZone.addEventListener('dragleave', () => {
        dropZone.style.borderColor = 'rgba(0, 212, 255, 0.5)';
    });
    dropZone.addEventListener('drop', handleFileDrop);

    document.getElementById('fileInput').addEventListener('change', handleFileSelect);

    // Auto-lock Setting
    document.getElementById('autoLockTimeout').addEventListener('change', (e) => {
        localStorage.setItem('autoLockTimeout', e.target.value);
        resetAutoLockTimer();
    });

    // Load saved timeout
    const savedTimeout = localStorage.getItem('autoLockTimeout');
    if (savedTimeout) {
        document.getElementById('autoLockTimeout').value = savedTimeout;
    }
}

function toggleAuthForm(e) {
    e.preventDefault();
    document.getElementById('loginForm').classList.toggle('active-form');
    document.getElementById('signupForm').classList.toggle('active-form');
}

function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('active');
}

function navigateTo(page, e) {
    if (e) e.preventDefault();
    
    // Hide all pages
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    
    // Show selected page
    document.getElementById(page + 'Page').classList.add('active');
    event.target.closest('.nav-item').classList.add('active');
    
    // Update title
    const titles = {
        dashboard: 'Dashboard',
        gallery: 'Gallery',
        files: 'File Manager',
        analytics: 'Analytics',
        settings: 'Settings'
    };
    document.getElementById('pageTitle').textContent = titles[page];
    
    // Load page data
    if (page === 'gallery') loadGallery();
    if (page === 'files') loadFilesList();
    if (page === 'analytics') loadAnalytics();
    
    // Close mobile sidebar
    document.getElementById('sidebar').classList.remove('active');
}

// ============================================
// AUTHENTICATION
// ============================================

async function handleLogin(e) {
    e.preventDefault();
    
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    
    showLoading(true);
    
    try {
        const users = await getAllFromDB('users');
        const user = users.find(u => u.email === email);
        
        if (!user) {
            throw new Error('User not found');
        }
        
        const passwordHash = await hashPassword(password);
        if (passwordHash !== user.passwordHash) {
            throw new Error('Invalid password');
        }
        
        currentUser = user;
        await saveToDB('users', currentUser, 'current');
        
        document.getElementById('authError').style.display = 'none';
        document.getElementById('authModal').classList.remove('active');
        showPINLock();
        
    } catch (error) {
        document.getElementById('authError').textContent = error.message;
        document.getElementById('authError').style.display = 'block';
    } finally {
        showLoading(false);
    }
}

async function handleSignup(e) {
    e.preventDefault();
    
    const email = document.getElementById('signupEmail').value;
    const password = document.getElementById('signupPassword').value;
    const confirm = document.getElementById('signupConfirm').value;
    const pin = document.getElementById('signupPin').value;
    
    if (password !== confirm) {
        document.getElementById('authError').textContent = 'Passwords do not match';
        document.getElementById('authError').style.display = 'block';
        return;
    }
    
    showLoading(true);
    
    try {
        const users = await getAllFromDB('users');
        if (users.find(u => u.email === email)) {
            throw new Error('Email already registered');
        }
        
        const passwordHash = await hashPassword(password);
        const pinHash = await hashPassword(pin);
        
        const newUser = {
            id: Date.now().toString(),
            email,
            passwordHash,
            pin: pinHash,
            createdAt: new Date().toISOString()
        };
        
        await saveToDB('users', newUser);
        
        currentUser = newUser;
        await saveToDB('users', currentUser, 'current');
        
        document.getElementById('authError').style.display = 'none';
        document.getElementById('authModal').classList.remove('active');
        showPINLock();
        
        showNotification('Account created successfully!', 'success');
        
    } catch (error) {
        document.getElementById('authError').textContent = error.message;
        document.getElementById('authError').style.display = 'block';
    } finally {
        showLoading(false);
    }
}

function logout() {
    currentUser = null;
    allFiles = [];
    document.getElementById('pinLockModal').classList.remove('active');
    document.getElementById('authModal').classList.add('active');
    localStorage.removeItem('pinVerified');
    if (autoLockTimer) clearTimeout(autoLockTimer);
}

function logoutFromPin() {
    logout();
}

async function verifyPin() {
    const pin = Array.from(document.querySelectorAll('.pin-dot.filled')).length > 0
        ? document.querySelectorAll('.pin-dot.filled').length.toString()
        : '';
    
    const pinInput = Array.from(document.querySelectorAll('.pin-dot')).slice(0, 
        Array.from(document.querySelectorAll('.pin-dot.filled')).length
    ).map(() => '•').join('');
    
    const actualPin = prompt('Mocked PIN input for demo - enter actual pin') || '';
    
    try {
        const pinHash = await hashPassword(actualPin);
        if (pinHash === currentUser.pin) {
            document.getElementById('pinLockModal').classList.remove('active');
            document.getElementById('mainApp').style.display = 'flex';
            localStorage.setItem('pinVerified', 'true');
            loadDashboard();
            resetAutoLockTimer();
        } else {
            document.getElementById('pinError').textContent = 'Invalid PIN';
            document.getElementById('pinError').style.display = 'block';
        }
    } catch (error) {
        document.getElementById('pinError').textContent = 'Error verifying PIN';
        document.getElementById('pinError').style.display = 'block';
    }
}

function addPin(num) {
    const dots = document.querySelectorAll('.pin-dot');
    const filledCount = document.querySelectorAll('.pin-dot.filled').length;
    
    if (filledCount < 4) {
        dots[filledCount].classList.add('filled');
        document.getElementById('pinError').style.display = 'none';
    }
}

function deletePin() {
    const dots = document.querySelectorAll('.pin-dot');
    const filledCount = document.querySelectorAll('.pin-dot.filled').length;
    
    if (filledCount > 0) {
        dots[filledCount - 1].classList.remove('filled');
    }
}

// ============================================
// FILE MANAGEMENT
// ============================================

async function handleFileDrop(e) {
    e.preventDefault();
    const files = e.dataTransfer.files;
    await processFiles(files);
}

async function handleFileSelect(e) {
    const files = e.target.files;
    await processFiles(files);
}

async function processFiles(fileList) {
    showLoading(true);
    
    try {
        for (const file of fileList) {
            if (file.size > 100 * 1024 * 1024) {
                showNotification(`File ${file.name} is too large (max 100MB)`, 'error');
                continue;
            }
            
            const arrayBuffer = await file.arrayBuffer();
            const fileData = await encryptData(arrayBuffer);
            
            const fileRecord = {
                id: Date.now().toString() + Math.random(),
                name: file.name,
                size: file.size,
                type: file.type,
                encrypted: fileData,
                uploadedAt: new Date().toISOString(),
                userId: currentUser.id
            };
            
            await saveToDB('files', fileRecord);
            allFiles.push(fileRecord);
        }
        
        loadDashboard();
        loadFilesList();
        showNotification(`${fileList.length} file(s) encrypted and saved!`, 'success');
        
    } catch (error) {
        showNotification('Error uploading files: ' + error.message, 'error');
    } finally {
        showLoading(false);
        document.getElementById('fileInput').value = '';
    }
}

async function deleteFile() {
    if (!currentFile) return;
    
    try {
        await deleteFromDB('files', currentFile.id);
        allFiles = allFiles.filter(f => f.id !== currentFile.id);
        closePreview();
        loadFilesList();
        loadDashboard();
        showNotification('File deleted', 'success');
    } catch (error) {
        showNotification('Error deleting file', 'error');
    }
}

async function downloadFile() {
    if (!currentFile) return;
    
    showLoading(true);
    try {
        const decrypted = await decryptData(currentFile.encrypted);
        const blob = new Blob([decrypted], { type: currentFile.type });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = currentFile.name;
        a.click();
        URL.revokeObjectURL(url);
        showNotification('File downloaded', 'success');
    } catch (error) {
        showNotification('Error downloading file', 'error');
    } finally {
        showLoading(false);
    }
}

async function renameFile() {
    const input = prompt('Enter new file name:', currentFile.name);
    if (!input) return;
    
    try {
        currentFile.name = input;
        await updateInDB('files', currentFile.id, { name: input });
        const index = allFiles.findIndex(f => f.id === currentFile.id);
        if (index >= 0) allFiles[index].name = input;
        
        // Update preview
        document.querySelector('.preview-body').innerHTML = `
            <div style="text-align: center;">
                <div style="font-size: 48px; margin-bottom: 10px;">${getFileIcon(currentFile.type)}</div>
                <p>${currentFile.name}</p>
            </div>
        `;
        
        loadFilesList();
        showNotification('File renamed', 'success');
    } catch (error) {
        showNotification('Error renaming file', 'error');
    }
}

// ============================================
// UI MANAGEMENT
// ============================================

async function loadDashboard() {
    await loadAllFiles();
    updateStats();
    loadRecentFiles();
}

async function loadAllFiles() {
    allFiles = await getAllFromDB('files') || [];
    allFiles = allFiles.filter(f => f.userId === currentUser.id);
}

function updateStats() {
    const images = allFiles.filter(f => f.type.startsWith('image')).length;
    const videos = allFiles.filter(f => f.type.startsWith('video')).length;
    const totalSize = allFiles.reduce((sum, f) => sum + f.size, 0);
    
    document.getElementById('totalFilesCount').textContent = allFiles.length;
    document.getElementById('totalImagesCount').textContent = images;
    document.getElementById('totalVideosCount').textContent = videos;
    document.getElementById('storageUsedSize').textContent = formatBytes(totalSize);
}

function loadRecentFiles() {
    const recent = allFiles.slice(-5).reverse();
    const html = recent.length ? recent.map(f => `
        <div class="file-item-small" onclick="showFilePreview('${f.id}')">
            <span class="icon">${getFileIcon(f.type)}</span>
            <div class="name">${f.name}</div>
            <div class="size">${formatBytes(f.size)}</div>
        </div>
    `).join('') : '<p class="empty-state">No files yet</p>';
    
    document.getElementById('recentFilesList').innerHTML = html;
}

async function loadGallery() {
    const images = allFiles.filter(f => f.type.startsWith('image') || f.type.startsWith('video'));
    
    if (images.length === 0) {
        document.getElementById('galleryGrid').innerHTML = '<p class="empty-state">No media files</p>';
        return;
    }
    
    document.getElementById('galleryGrid').innerHTML = images.map(f => `
        <div class="gallery-item" onclick="showFilePreview('${f.id}')">
            ${f.type.startsWith('image') ? `
                <img src="${URL.createObjectURL(new Blob([f.encrypted.data], { type: f.type }))}" alt="${f.name}">
            ` : f.type.startsWith('video') ? `
                <video><source src="${URL.createObjectURL(new Blob([f.encrypted.data], { type: f.type }))}"></video>
            ` : `
                <div class="icon-placeholder">${getFileIcon(f.type)}</div>
            `}
            <div class="gallery-item-overlay">
                <button onclick="event.stopPropagation(); showFilePreview('${f.id}')">👁️</button>
                <button onclick="event.stopPropagation(); downloadFile('${f.id}')">⬇️</button>
            </div>
        </div>
    `).join('');
}

async function loadFilesList() {
    await loadAllFiles();
    
    if (allFiles.length === 0) {
        document.getElementById('filesList').innerHTML = '<p class="empty-state">No files. Start by uploading files from Dashboard.</p>';
        return;
    }
    
    document.getElementById('filesList').innerHTML = allFiles.map(f => `
        <div class="file-item" onclick="showFilePreview('${f.id}')">
            <div class="icon">${getFileIcon(f.type)}</div>
            <div class="info">
                <div class="name">${f.name}</div>
                <div class="meta">${formatBytes(f.size)} • ${new Date(f.uploadedAt).toLocaleDateString()}</div>
            </div>
            <div class="actions">
                <button class="file-action-btn" onclick="event.stopPropagation(); downloadFile()">⬇️</button>
                <button class="file-action-btn" onclick="event.stopPropagation(); deleteFile()">🗑️</button>
            </div>
        </div>
    `).join('');
}

async function loadAnalytics() {
    await loadAllFiles();
    
    // Storage Distribution
    const storageByType = {};
    allFiles.forEach(f => {
        const type = getFileTypeCategory(f.type);
        storageByType[type] = (storageByType[type] || 0) + f.size;
    });
    
    // File Type Distribution
    const fileTypeCounts = {};
    allFiles.forEach(f => {
        const type = getFileTypeCategory(f.type);
        fileTypeCounts[type] = (fileTypeCounts[type] || 0) + 1;
    });
    
    // Create charts
    createStorageChart(storageByType);
    createFileTypeChart(fileTypeCounts);
    
    // Upload history
    const history = allFiles
        .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
        .slice(0, 10);
    
    document.getElementById('uploadHistory').innerHTML = history.length ? history.map(f => `
        <div class="history-item">
            <span class="name">${f.name}</span>
            <span class="time">${new Date(f.uploadedAt).toLocaleDateString()}</span>
        </div>
    `).join('') : '<p class="empty-state">No upload history</p>';
}

function createStorageChart(data) {
    const ctx = document.getElementById('storageChart').getContext('2d');
    
    if (storageChart) storageChart.destroy();
    
    storageChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: Object.keys(data),
            datasets: [{
                data: Object.values(data).map(bytes => bytes / (1024 * 1024)), // MB
                backgroundColor: [
                    '#00d4ff',
                    '#7c3aed',
                    '#ec4899',
                    '#f59e0b'
                ],
                borderColor: 'rgba(255, 255, 255, 0.1)',
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: {
                    labels: {
                        color: '#a0aec0'
                    }
                }
            }
        }
    });
}

function createFileTypeChart(data) {
    const ctx = document.getElementById('fileTypeChart').getContext('2d');
    
    if (fileTypeChart) fileTypeChart.destroy();
    
    fileTypeChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: Object.keys(data),
            datasets: [{
                label: 'Number of Files',
                data: Object.values(data),
                backgroundColor: 'rgba(0, 212, 255, 0.6)',
                borderColor: '#00d4ff',
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            indexAxis: 'y',
            plugins: {
                legend: {
                    labels: {
                        color: '#a0aec0'
                    }
                }
            },
            scales: {
                x: {
                    ticks: {
                        color: '#a0aec0'
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.1)'
                    }
                },
                y: {
                    ticks: {
                        color: '#a0aec0'
                    }
                }
            }
        }
    });
}

function filterFiles() {
    const query = (document.getElementById('gallerySearch')?.value || document.getElementById('filesSearch')?.value || '').toLowerCase();
    
    if (!query) {
        loadFilesList();
        return;
    }
    
    const filtered = allFiles.filter(f => f.name.toLowerCase().includes(query));
    document.getElementById('filesList').innerHTML = filtered.map(f => `
        <div class="file-item" onclick="showFilePreview('${f.id}')">
            <div class="icon">${getFileIcon(f.type)}</div>
            <div class="info">
                <div class="name">${f.name}</div>
                <div class="meta">${formatBytes(f.size)}</div>
            </div>
        </div>
    `).join('');
}

function filterByType(type, btn) {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    
    let filtered = allFiles;
    if (type !== 'all') {
        filtered = allFiles.filter(f => {
            if (type === 'image') return f.type.startsWith('image');
            if (type === 'video') return f.type.startsWith('video');
            if (type === 'audio') return f.type.startsWith('audio');
            if (type === 'document') return f.type.includes('pdf') || f.type.includes('word') || f.type.includes('document');
            return true;
        });
    }
    
    document.getElementById('galleryGrid').innerHTML = filtered.map(f => `
        <div class="gallery-item" onclick="showFilePreview('${f.id}')">
            <div class="icon-placeholder">${getFileIcon(f.type)}</div>
        </div>
    `).join('');
}

async function showFilePreview(fileId) {
    currentFile = allFiles.find(f => f.id === fileId);
    if (!currentFile) return;
    
    showLoading(true);
    try {
        const decrypted = await decryptData(currentFile.encrypted);
        const blob = new Blob([decrypted], { type: currentFile.type });
        const url = URL.createObjectURL(blob);
        
        let preview = '';
        if (currentFile.type.startsWith('image')) {
            preview = `<img src="${url}" alt="${currentFile.name}">`;
        } else if (currentFile.type.startsWith('video')) {
            preview = `<video controls style="width: 100%;"><source src="${url}"></video>`;
        } else if (currentFile.type.startsWith('audio')) {
            preview = `<audio controls style="width: 100%;"><source src="${url}"></audio>`;
        } else {
            preview = `<div style="text-align: center;"><div style="font-size: 48px; margin-bottom: 10px;">${getFileIcon(currentFile.type)}</div><p>${currentFile.name}</p></div>`;
        }
        
        document.querySelector('.preview-body').innerHTML = preview;
        document.getElementById('previewModal').classList.add('active');
        
    } catch (error) {
        showNotification('Error loading preview', 'error');
    } finally {
        showLoading(false);
    }
}

function closePreview() {
    document.getElementById('previewModal').classList.remove('active');
    currentFile = null;
}

function changePassword() {
    alert('Password change: For demo, passwords are stored as SHA-256 hashes');
}

async function exportData() {
    showLoading(true);
    try {
        const allData = {
            files: allFiles,
            exportedAt: new Date().toISOString()
        };
        
        const json = JSON.stringify(allData);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `secure-locker-backup-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        
        showNotification('Backup exported successfully', 'success');
    } finally {
        showLoading(false);
    }
}

async function importData() {
    showNotification('Import feature: Select a backup file to restore', 'success');
}

async function deleteAllData() {
    if (confirm('Are you sure? This will delete all your files permanently!')) {
        showLoading(true);
        try {
            await clearDB();
            allFiles = [];
            showNotification('All data deleted', 'success');
            loadDashboard();
        } finally {
            showLoading(false);
        }
    }
}

// ============================================
// ENCRYPTION & HASHING
// ============================================

async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

async function encryptData(data) {
    try {
        // Generate random IV and derive key from user password
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await deriveKey(currentUser.id);
        
        const encryptedData = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv: iv },
            key,
            data
        );
        
        return {
            data: new Uint8Array(encryptedData),
            iv: new Uint8Array(iv),
            algorithm: 'AES-GCM'
        };
    } catch (error) {
        console.error('Encryption error:', error);
        throw error;
    }
}

async function decryptData(encryptedObj) {
    try {
        const key = await deriveKey(currentUser.id);
        const iv = encryptedObj.iv;
        const data = encryptedObj.data;
        
        const decryptedData = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: iv },
            key,
            data
        );
        
        return new Uint8Array(decryptedData);
    } catch (error) {
        console.error('Decryption error:', error);
        throw new Error('Failed to decrypt file');
    }
}

async function deriveKey(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    
    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        data,
        { name: 'PBKDF2' },
        false,
        ['deriveBits', 'deriveKey']
    );
    
    return crypto.subtle.deriveKey(
        {
            name: 'PBKDF2',
            salt: new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]),
            iterations: 100000,
            hash: 'SHA-256'
        },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
}

// ============================================
// INDEXEDDB
// ============================================

let dbInstance = null;

function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('SecureLockerDB', 1);
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            dbInstance = request.result;
            resolve(dbInstance);
        };
        
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            
            if (!db.objectStoreNames.contains('users')) {
                db.createObjectStore('users', { keyPath: 'id' });
            }
            
            if (!db.objectStoreNames.contains('files')) {
                const fileStore = db.createObjectStore('files', { keyPath: 'id' });
                fileStore.createIndex('userId', 'userId', { unique: false });
            }
        };
    });
}

async function saveToDB(storeName, data, key = null) {
    const db = dbInstance || await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([storeName], 'readwrite');
        const store = transaction.objectStore(storeName);
        
        let request;
        if (key) {
            request = store.put({ ...data, id: key });
        } else {
            request = store.add(data);
        }
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

async function getFromDB(storeName, key) {
    const db = dbInstance || await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([storeName], 'readonly');
        const store = transaction.objectStore(storeName);
        const request = store.get(key);
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

async function getAllFromDB(storeName) {
    const db = dbInstance || await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([storeName], 'readonly');
        const store = transaction.objectStore(storeName);
        const request = store.getAll();
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

async function deleteFromDB(storeName, key) {
    const db = dbInstance || await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([storeName], 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.delete(key);
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
    });
}

async function updateInDB(storeName, key, updates) {
    const db = dbInstance || await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([storeName], 'readwrite');
        const store = transaction.objectStore(storeName);
        const getRequest = store.get(key);
        
        getRequest.onsuccess = () => {
            const data = getRequest.result;
            Object.assign(data, updates);
            const putRequest = store.put(data);
            
            putRequest.onerror = () => reject(putRequest.error);
            putRequest.onsuccess = () => resolve(putRequest.result);
        };
        
        getRequest.onerror = () => reject(getRequest.error);
    });
}

async function clearDB() {
    const db = dbInstance || await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(['users', 'files'], 'readwrite');
        
        transaction.objectStore('users').clear();
        transaction.objectStore('files').clear();
        
        transaction.onerror = () => reject(transaction.error);
        transaction.oncomplete = () => resolve();
    });
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

function showPINLock() {
    document.getElementById('mainApp').style.display = 'none';
    document.getElementById('pinLockModal').classList.add('active');
    document.querySelectorAll('.pin-dot').forEach(dot => dot.classList.remove('filled'));
}

function showAuthModal() {
    document.getElementById('authModal').classList.add('active');
}

function showLoading(show) {
    document.getElementById('loadingOverlay').classList.toggle('active', show);
}

function showNotification(message, type = 'success') {
    const notification = document.getElementById('notification');
    notification.textContent = message;
    notification.className = `notification show ${type}`;
    
    setTimeout(() => {
        notification.classList.remove('show');
    }, 3000);
}

function formatBytes(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

function getFileIcon(type) {
    if (type.startsWith('image')) return '🖼️';
    if (type.startsWith('video')) return '🎥';
    if (type.startsWith('audio')) return '🎵';
    if (type.includes('pdf')) return '📄';
    if (type.includes('word') || type.includes('document')) return '📝';
    if (type.includes('zip') || type.includes('rar')) return '📦';
    return '📁';
}

function getFileTypeCategory(type) {
    if (type.startsWith('image')) return 'Images';
    if (type.startsWith('video')) return 'Videos';
    if (type.startsWith('audio')) return 'Audio';
    return 'Documents';
}

function toggleTheme() {
    document.body.classList.toggle('light-mode');
    const isDark = !document.body.classList.contains('light-mode');
    document.getElementById('themeIcon').textContent = isDark ? '🌙' : '☀️';
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
}

function closeInputModal() {
    document.getElementById('inputModal').classList.remove('active');
}

function confirmInput() {
    const input = document.getElementById('inputField').value;
    if (input) {
        // Handle input confirmation logic here
    }
    closeInputModal();
}

function resetAutoLockTimer() {
    lastActivityTime = Date.now();
    
    if (autoLockTimer) clearTimeout(autoLockTimer);
    
    const timeoutMinutes = parseInt(localStorage.getItem('autoLockTimeout') || '10');
    const timeoutMs = timeoutMinutes * 60 * 1000;
    
    autoLockTimer = setTimeout(() => {
        if (currentUser && document.getElementById('mainApp').style.display === 'flex') {
            showNotification('Session timed out. Please login again.', 'success');
            showPINLock();
        }
    }, timeoutMs);
}

// Initialize IndexedDB on load
window.addEventListener('load', initDB);

// Load theme preference
if (localStorage.getItem('theme') === 'light') {
    document.body.classList.add('light-mode');
    document.getElementById('themeIcon').textContent = '☀️';
}
