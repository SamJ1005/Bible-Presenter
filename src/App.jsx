import React, { useRef, useEffect, useState, useCallback, useMemo } from "react";
import { Toaster, toast } from "react-hot-toast";
import { saveMemory, loadMemory } from "./hooks/useLocalMemory";
import { db, auth } from './firebase';
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot, setDoc, deleteDoc, collection, getDocs, getDoc } from "firebase/firestore";
import "./index.css";
import Settings from "./components/Settings";
import Header from "./components/Header";

import useTheme from "./hooks/useTheme";
import useBible from "./hooks/useBible";
import usePresentation from "./hooks/usePresentation";
import useNavigation from "./hooks/useNavigation";
import useSearch from "./hooks/useSearch";
import useVerseIssues from "./hooks/useVerseIssues";

import BookList from "./components/BookList";
import ChapterList from "./components/ChapterList";
import VerseList from "./components/VerseList";
import RecentList from "./components/RecentList";
import ChapterTable from "./components/ChapterTable";
import Prelist from "./components/Prelist";
import Songs from "./components/Songs";
import ReportVerseDialog from "./components/ReportVerseDialog";
import BibleMaintenance from "./components/BibleMaintenance";
import UpdateNotificationModal from "./components/UpdateNotificationModal";
import { isMaintenanceAllowed } from "./utils/maintenanceAuth";
import { getTamilBookName } from "./utils/bibleBooks";
import { toStreamableMediaUrl } from "./utils/mediaUrl";
import { resolvePresentationDimensions } from "./utils/presentationDimensions";
import { resolveSongBgSettings } from "./components/presentation/slideDefaults";
import { SantaHat, SnowBorder, ChristmasSnowfall } from "./components/ChristmasDecor";

const CLOUDINARY_CLOUD_NAME = "dojyn0gux";
const CLOUDINARY_UPLOAD_PRESET = "bible_app";

const getCleanImagePublicId = (fileName) => {
  if (!fileName) return "image";
  return fileName
    .replace(/\.[^/.]+$/, "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_");
};

const checkCloudinaryImageExists = async (publicId, fileName) => {
  if (!publicId) return null;
  // Never probe Cloudinary image endpoints for video files
  if (/\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(String(fileName || ""))) {
    return null;
  }
  const ext = (fileName || "").split(".").pop();
  const testUrls = [
    `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/${publicId}`,
  ];
  if (ext) {
    testUrls.push(`https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/${publicId}.${ext}`);
  }

  for (const testUrl of testUrls) {
    try {
      const res = await fetch(testUrl, { method: "HEAD" });
      if (res.ok) {
        return testUrl;
      }
    } catch {
      // ignore network errors and check next candidate
    }
  }
  return null;
};

export default function App() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);

  // Background auto-check for new software releases on GitHub
  useEffect(() => {
    const checkUpdates = async () => {
      try {
        const checker = window.electron?.checkForUpdates || window.api?.checkForUpdates;
        if (!checker) return;

        const info = await checker();
        if (info && info.updateAvailable) {
          setUpdateInfo(info);
          try {
            const snooze = JSON.parse(localStorage.getItem("snooze_update") || "{}");
            const isSameVersion = snooze.version === info.latestVersion;
            const isWithin24Hours =
              snooze.timestamp && Date.now() - snooze.timestamp < 24 * 60 * 60 * 1000;
            if (!isSameVersion || !isWithin24Hours) {
              setShowUpdateModal(true);
            }
          } catch {
            setShowUpdateModal(true);
          }
        }
      } catch (err) {
        console.warn("[App] Auto update check failed:", err);
      }
    };

    const timer = setTimeout(checkUpdates, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Disable Ctrl+A across the app except inside text inputs / editable fields (e.g. search bar)
  useEffect(() => {
    const handleSelectAllGuard = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        const el = document.activeElement;
        const isEditable =
          el &&
          (el.tagName === "INPUT" ||
            el.tagName === "TEXTAREA" ||
            el.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
        }
      }
    };
    window.addEventListener("keydown", handleSelectAllGuard, true);
    return () => window.removeEventListener("keydown", handleSelectAllGuard, true);
  }, []);
  
  const [settings, setSettings] = useState(() => {
    const loaded = loadMemory("settings", {
      presentationBgType: "solid",
      presentationSolidColor: "#000000",
      presentationBgImage: null,
      presentationBgFit: "fill",
      presentationBgOpacity: 1,
      lowerThirdBgImage: null,
      lowerThirdBgType: "transparent",
      lowerThirdBgColor: "#000000",
      lowerThirdBgOpacity: 0.75,
      watermarkOpacity: 1,
      enableTransition: true,
      refUnderlineColor: "#b4b4b4",
      refUnderlineOpacity: 0.92,
      showFullscreenWindow: true,
      showLowerThirdWindow: false,
      tamilFontOffset: 0,
      englishFontOffset: 0,
      indexFontOffset: 0,
      isTamilEnabled: true,
      isEnglishEnabled: true,
      preferredDisplayId: 'auto',
      presentationAspectRatio: '16:9',
      presentationDimensions: { preset: '16:9', width: 1920, height: 1080 },
    });
    // Clean up removed legacy templates
    if (loaded && typeof loaded.lowerThirdBgImage === 'string' && loaded.lowerThirdBgImage.startsWith('templates/lt ')) {
      loaded.lowerThirdBgImage = null;
    }
    return loaded;
  });

  useEffect(() => {
    saveMemory("settings", settings);
  }, [settings]);

  // Sync display settings to Electron
  useEffect(() => {
    if (settings.preferredDisplayId && window.api?.setPreferredDisplay) {
      window.api.setPreferredDisplay(settings.preferredDisplayId);
    }
  }, [settings.preferredDisplayId]);

  // Utility to get user-specific memory keys for isolation
  const getMemKey = useCallback((key) => {
    const uid = auth.currentUser?.uid || 'guest';
    return `user_${uid}_${key}`;
  }, []);

  // ---- Queue Manager State ----
  const [queueMeta, setQueueMeta] = useState(() => {
    const key = auth.currentUser ? `user_${auth.currentUser.uid}_queueMeta` : `user_guest_queueMeta`;
    const saved = loadMemory(key, null);
    if (saved && saved.queues && saved.queues.length > 0) return saved;
    // Migration: create default queue
    return {
      activeId: "default",
      queues: [{ id: "default", name: "Default Queue", syncEnabled: false }]
    };
  });

  useEffect(() => {
    saveMemory(getMemKey("queueMeta"), queueMeta);
  }, [queueMeta, getMemKey]);

  const activeQueueInfo = queueMeta.queues.find(q => q.id === queueMeta.activeId) || queueMeta.queues[0];

  // Cloud playlists state: { [queueId]: { name, lastModified, itemCount } }
  const [cloudPlaylists, setCloudPlaylists] = useState({});
  const [cloudLoading, setCloudLoading] = useState(false);
  // Sync status map: { [queueId]: 'synced' | 'local' | 'unsynced' | 'cloud-only' }
  const [syncStatus, setSyncStatus] = useState({});

  // ---- theme + UI state
  const { theme, toggleTheme, applyThemeGlobals, scrollbarStyle } = useTheme();
  const [activeTab, setActiveTab] = useState("bible");
  const [isBlankMode, setIsBlankMode] = useState(false); // Track if presentation is in blank mode
  const [recent, setRecent] = useState([]); // Session-only recent list

  // ---- Verse Issue Reporting State ----
  const [reportDialogVerse, setReportDialogVerse] = useState(null); // { book, chapter, verse }

  /* ITEM STATE — loaded per active queue */
  const [prelistedItems, setPrelistedItems] = useState(() => {
    const key = auth.currentUser ? `user_${auth.currentUser.uid}_queueMeta` : `user_guest_queueMeta`;
    const tempMeta = loadMemory(key, { activeId: 'default' });
    const qKey = auth.currentUser 
      ? `user_${auth.currentUser.uid}_queue_items_${tempMeta.activeId}`
      : `user_guest_queue_items_${tempMeta.activeId}`;
    
    // Try queue-specific key first
    let loaded = loadMemory(qKey, null);
    // Migration: if no queue-specific items but old "prelistedItems" exists
    if (!loaded && tempMeta.activeId === "default") {
      loaded = loadMemory("prelistedItems", []);
    }
    if (!loaded) loaded = [];
    // Filter/recover stale blob URLs on reload
    return loaded.map(item => {
      if (item.type === 'file' && item.url && item.url.startsWith('blob:')) {
        if (item.path) {
          const localUrl = `local-file:///${item.path.replace(/\\/g, '/')}`;
          return {
            ...item,
            url: localUrl,
            localUrl,
            localPreview: localUrl,
          };
        }
        if (item.localUrl && !item.localUrl.startsWith('blob:') && !item.localUrl.startsWith('[')) {
          return { ...item, url: item.localUrl };
        }
        return null; // Expired blob with no path or localUrl
      }
      return item;
    }).filter(Boolean);
  });

  const [prelistActiveId, setPrelistActiveId] = useState(null); // Active item selection

  // Auth & User State
  const [user, setUser] = useState(null);
  const isRemoteUpdate = useRef(false);

  // Listen for auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      const previousUser = user;
      setUser(currentUser);

      if (currentUser) {
        console.log('[AUTH] User logged in:', { uid: currentUser.uid, email: currentUser.email });
        
        // Populate user profile info (e.g. username) from Firestore if available
        getDoc(doc(db, "users", currentUser.uid)).then((docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            if (data?.username) {
              currentUser.username = data.username;
              setUser((prev) => (prev && prev.uid === currentUser.uid ? { ...prev, username: data.username } : prev));
            }
          }
        }).catch((err) => {
          console.warn('[AUTH] Failed to fetch user profile doc:', err);
        });

        // If switching from a different user (or from guest), reset local state
        if (!previousUser || previousUser.uid !== currentUser.uid) {
          // Load this specific user's meta from storage, or use default
          const userMeta = loadMemory(`user_${currentUser.uid}_queueMeta`, {
            activeId: "default",
            queues: [{ id: "default", name: "Default Queue", syncEnabled: true }]
          });
          
          setQueueMeta(userMeta);

          // Load items for the active queue of this user
          const loadedItems = loadMemory(`user_${currentUser.uid}_queue_items_${userMeta.activeId}`, []);
          setPrelistedItems(loadedItems);
          setPrelistActiveId(null);
          setSyncStatus({});
        }
        
        // Fetch this user's playlists from Firestore
        fetchCloudPlaylists(currentUser.uid);
      } else {
        console.log('[AUTH] Logged out / Guest mode');
        // Clear all cloud data
        setCloudPlaylists({});
        setSyncStatus({});
        
        // Reset to a fresh default queue (no leftover data from previous user)
        if (previousUser) {
          const freshMeta = {
            activeId: "default",
            queues: [{ id: "default", name: "Default Queue", syncEnabled: false }]
          };
          setQueueMeta(freshMeta);
          setPrelistedItems([]);
          setPrelistActiveId(null);
          // Clear the cached cloud data
          saveMemory(getMemKey('cloudPlaylistsCache'), {});
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Ensure non-authorized users cannot access or remain on the maintenance tab
  useEffect(() => {
    if (activeTab === "maintenance" && !isMaintenanceAllowed(user)) {
      setActiveTab("bible");
    }
  }, [activeTab, user]);

  const isVideoFileItem = (item) => {
    if (!item) return false;
    const fType = String(item.fileType || "").toLowerCase();
    const fName = String(item.name || item.path || "").toLowerCase();
    return fType.startsWith("video") || /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(fName);
  };

  // Helper: Strip large data from items before syncing to cloud
  // Firestore has a 1 MB document size limit. File items with base64 data URLs
  // are too large — we strip them and keep files local-only.
  const sanitizeItemsForCloud = (items) => {
    return items.map(item => {
      if (item.type === 'file') {
        const isVideo = isVideoFileItem(item);
        // Strip out the large base64 localPreview before saving to Firestore
        const { localPreview, ...itemToSync } = item;

        if (isVideo) {
          // Videos are strictly local-only and never uploaded to or resolved from Cloudinary
          return {
            ...itemToSync,
            url: '[local-only]',
            imageUrl: null,
            localUrl: item.localUrl || null,
            path: item.path || null,
            isLocalOnly: true,
            localOnly: true,
          };
        }

        // Under strict requirements, the `url` for synced images MUST be a valid cloud URL.
        const isCloudUrl = item.url && (item.url.startsWith('https://firebasestorage') || item.url.startsWith('https://res.cloudinary.com'));
        
        return { 
          ...itemToSync, 
          url: isCloudUrl ? itemToSync.url : '[offline-or-failed-upload]', 
          imageUrl: item.imageUrl || (isCloudUrl ? itemToSync.url : null),
          localUrl: item.localUrl || null,
          path: item.path || null,
          localOnly: !isCloudUrl 
        };
      }
      // For verse items, strip any very large custom text (safety net)
      const sanitized = { ...item };
      if (sanitized.customTamil && sanitized.customTamil.length > 5000) {
        sanitized.customTamil = sanitized.customTamil.substring(0, 5000);
      }
      if (sanitized.customEnglish && sanitized.customEnglish.length > 5000) {
        sanitized.customEnglish = sanitized.customEnglish.substring(0, 5000);
      }
      return sanitized;
    });
  };

  // Fetch all cloud playlists for the user (with offline cache)
  const fetchCloudPlaylists = useCallback(async (uid) => {
    if (!uid) return;
    setCloudLoading(true);
    try {
      const queuesRef = collection(db, "users", uid, "queues");
      const snapshot = await getDocs(queuesRef);
      const playlists = {};
      const newSyncStatus = {};

      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        playlists[docSnap.id] = {
          name: data.name || 'Untitled',
          lastModified: data.lastModified || null,
          itemCount: data.items ? data.items.length : 0,
        };
        // Cache the full playlist items locally for offline access
        saveMemory(getMemKey(`queue_items_${docSnap.id}`), data.items || []);
        if (data.lastModified) {
          saveMemory(getMemKey(`queue_modified_${docSnap.id}`), data.lastModified);
        }
      });

      // Cache the cloud playlists metadata for offline use
      saveMemory(getMemKey('cloudPlaylistsCache'), playlists);

      setCloudPlaylists(playlists);

      // Auto-import cloud playlists as local queues if not already present
      // This ensures they are available in the queue selector even offline
      let metaUpdated = false;
      const newQueues = [...queueMeta.queues];
      Object.entries(playlists).forEach(([cloudId, info]) => {
        if (!newQueues.find((q) => q.id === cloudId)) {
          newQueues.push({ id: cloudId, name: info.name, syncEnabled: true });
          metaUpdated = true;
        }
      });
      if (metaUpdated) {
        setQueueMeta((prev) => ({ ...prev, queues: newQueues }));
      }

      // Calculate sync status for each local queue
      queueMeta.queues.forEach((q) => {
        if (!q.syncEnabled) {
          newSyncStatus[q.id] = 'local'; // Not synced by choice
        } else if (playlists[q.id]) {
          // Compare timestamps
          const localModified = loadMemory(getMemKey(`queue_modified_${q.id}`), null);
          const cloudModified = playlists[q.id].lastModified;
          if (localModified && cloudModified && localModified === cloudModified) {
            newSyncStatus[q.id] = 'synced';
          } else {
            newSyncStatus[q.id] = 'unsynced';
          }
        } else {
          newSyncStatus[q.id] = 'local'; // Only on this device
        }
      });

      // Mark cloud-only playlists (ones not yet in local queues — shouldn't happen after auto-import above)
      Object.keys(playlists).forEach((cloudId) => {
        if (!newQueues.find((q) => q.id === cloudId)) {
          newSyncStatus[cloudId] = 'cloud-only';
        }
      });

      setSyncStatus(newSyncStatus);
    } catch (err) {
      if (err.code !== 'permission-denied') {
        console.error('Failed to fetch cloud playlists:', err);
      }
      // OFFLINE FALLBACK: Load cached cloud playlists metadata
      const cached = loadMemory(getMemKey('cloudPlaylistsCache'), null);
      if (cached && Object.keys(cached).length > 0) {
        setCloudPlaylists(cached);
        // All cached playlists items are already in localStorage (queue_items_<id>)
        // so they are accessible even offline
        const offlineStatus = {};
        Object.keys(cached).forEach((id) => {
          offlineStatus[id] = 'local'; // Show as local when offline
        });
        queueMeta.queues.forEach((q) => {
          if (!offlineStatus[q.id]) {
            offlineStatus[q.id] = 'local';
          }
        });
        setSyncStatus(offlineStatus);
      }
    } finally {
      setCloudLoading(false);
    }
  }, [queueMeta.queues, getMemKey]);

  // Load a cloud playlist into local queue
  const loadCloudPlaylist = useCallback(async (cloudQueueId) => {
    if (!user) return;
    try {
      const queueRef = doc(db, "users", user.uid, "queues", cloudQueueId);
      const docSnap = await getDoc(queueRef);
      if (!docSnap.exists()) {
        toast.error('Playlist not found in cloud');
        return;
      }
      const data = docSnap.data();
      const items = data.items || [];
      const name = data.name || 'Cloud Playlist';
      const lastModified = data.lastModified || new Date().toISOString();

      // Check if this queue already exists locally
      const existingQueue = queueMeta.queues.find((q) => q.id === cloudQueueId);
      if (existingQueue) {
        // Replace items in existing queue
        if (cloudQueueId === queueMeta.activeId) {
          isRemoteUpdate.current = true;
          setPrelistedItems(items);
        } else {
          saveMemory(getMemKey(`queue_items_${cloudQueueId}`), items);
        }
        saveMemory(getMemKey(`queue_modified_${cloudQueueId}`), lastModified);
        // Update sync status
        setSyncStatus((prev) => ({ ...prev, [cloudQueueId]: 'synced' }));
        toast.success(`Loaded "${name}" from cloud`);
      } else {
        // Create new local queue from cloud
        saveMemory(getMemKey(`queue_items_${cloudQueueId}`), items);
        saveMemory(getMemKey(`queue_modified_${cloudQueueId}`), lastModified);
        // Save current items before switching
        saveMemory(getMemKey(`queue_items_${queueMeta.activeId}`), prelistedItems);
        setQueueMeta((prev) => ({
          activeId: cloudQueueId,
          queues: [...prev.queues, { id: cloudQueueId, name, syncEnabled: true }],
        }));
        setPrelistedItems(items);
        setPrelistActiveId(null);
        setSyncStatus((prev) => ({ ...prev, [cloudQueueId]: 'synced' }));
        toast.success(`Imported "${name}" from cloud`);
      }
    } catch (err) {
      console.error('Failed to load cloud playlist:', err);
      toast.error('Failed to load playlist from cloud');
    }
  }, [user, queueMeta, prelistedItems, getMemKey]);

  // Force sync current queue to cloud
  const syncQueueNow = useCallback(async () => {
    if (!user || !activeQueueInfo) return;
    try {
      const queueRef = doc(db, "users", user.uid, "queues", queueMeta.activeId);
      const now = new Date().toISOString();
      const cloudItems = sanitizeItemsForCloud(prelistedItems);
      await setDoc(queueRef, {
        name: activeQueueInfo.name,
        items: cloudItems,
        lastModified: now,
      }, { merge: true });
      saveMemory(getMemKey(`queue_modified_${queueMeta.activeId}`), now);
      setSyncStatus((prev) => ({ ...prev, [queueMeta.activeId]: 'synced' }));
      toast.success('☁ Playlist synced to cloud');
      console.log('[SYNC] Manual sync success:', activeQueueInfo.name, `(${cloudItems.length} items)`);
      // Refresh cloud list
      fetchCloudPlaylists(user.uid);
    } catch (err) {
      console.error('[SYNC] Manual sync failed:', err);
      if (err.message && err.message.includes('maximum allowed size')) {
        toast.error('Playlist too large for cloud. Try removing some file items.');
      } else {
        toast.error('Sync failed: ' + (err.message || 'Unknown error'));
      }
    }
  }, [user, activeQueueInfo, queueMeta.activeId, prelistedItems, fetchCloudPlaylists, getMemKey]);

  // Sync Queue with Firestore (auto-sync when user is logged in)
  useEffect(() => {
    if (user && settings.cloudSyncEnabled !== false) {
      // Subscribe to Firestore subcollection for this queue
      const queueRef = doc(db, "users", user.uid, "queues", queueMeta.activeId);
      const unsubscribeSnapshot = onSnapshot(queueRef, (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data && data.items) {
            // Merge cloud items with local items to preserve file URLs
            // Cloud items may have '[local-file]' for file items since base64 is too large for Firestore
            const localItems = loadMemory(getMemKey(`queue_items_${queueMeta.activeId}`), []);
            
            // We use an async function to handle potential downloads, but set state inside
            const processMergedItems = async () => {
              const mergedItems = await Promise.all(data.items.map(async cloudItem => {
                // If a cloud item is a file, verify it has a valid URL
                if (cloudItem.type === 'file') {
                  const localMatch = localItems.find(li => li.id === cloudItem.id);
                  const isVideo = isVideoFileItem(cloudItem) || isVideoFileItem(localMatch);
                  let newUrl = cloudItem.url;
                  let newLocalUrl = localMatch?.localUrl || cloudItem.localUrl || null;
                  let newPath = localMatch?.path || cloudItem.path || null;
                  let cloudUrl = isVideo ? null : cloudItem.imageUrl;

                  // Videos MUST ALWAYS resolve from local path — NEVER check Cloudinary or download from cloud
                  if (isVideo) {
                    if (localMatch?.url && !String(localMatch.url).startsWith('[') && !String(localMatch.url).startsWith('https://res.cloudinary.com')) {
                      newUrl = localMatch.url;
                    } else if (newLocalUrl && !String(newLocalUrl).startsWith('[') && !String(newLocalUrl).startsWith('https://res.cloudinary.com')) {
                      newUrl = newLocalUrl;
                    } else if (newPath) {
                      newUrl = `local-file:///${String(newPath).replace(/\\/g, '/')}`;
                    } else {
                      newUrl = '[local-only]';
                    }

                    return {
                      ...cloudItem,
                      url: newUrl,
                      imageUrl: null,
                      localUrl: newLocalUrl || (newUrl !== '[local-only]' ? newUrl : null),
                      path: newPath,
                      isLocalOnly: true,
                      localPreview: localMatch?.localPreview || newLocalUrl || (newUrl !== '[local-only]' ? newUrl : null),
                    };
                  }

                  // Images only: if imageUrl is missing or invalid, check Cloudinary by image name
                  if (!cloudUrl || !cloudUrl.startsWith('https://res.cloudinary.com')) {
                    if (newUrl && newUrl.startsWith('https://res.cloudinary.com')) {
                      cloudUrl = newUrl;
                    } else if (cloudItem.name) {
                      const publicId = getCleanImagePublicId(cloudItem.name);
                      const foundUrl = await checkCloudinaryImageExists(publicId, cloudItem.name);
                      if (foundUrl) {
                        cloudUrl = foundUrl;
                        newUrl = foundUrl;
                      }
                    }
                  }
                  
                  // If cloud URL is invalid/local-only, preserve working local file URL from localMatch or path
                  if (!newUrl || newUrl === '[offline-or-failed-upload]' || newUrl === '[local-file]' || newUrl === '[local-only]') {
                    if (cloudUrl && cloudUrl.startsWith('https://res.cloudinary.com')) {
                      newUrl = cloudUrl;
                    } else if (localMatch?.url && !localMatch.url.startsWith('[')) {
                      newUrl = localMatch.url;
                    } else if (newLocalUrl) {
                      newUrl = newLocalUrl;
                    } else if (newPath) {
                      newUrl = `local-file:///${newPath.replace(/\\/g, '/')}`;
                    }
                  }
                  
                  // If we have an imageUrl from Cloudinary/Firebase but no localUrl or the localUrl is missing, download it
                  if (cloudUrl && (cloudUrl.startsWith('https://firebasestorage') || cloudUrl.startsWith('https://res.cloudinary.com'))) {
                     // Check if local image actually exists or if we need to cache it now
                     if (!newLocalUrl || newLocalUrl === '[uploading]' || newLocalUrl === '[local-only]' || newLocalUrl.startsWith('[')) {
                         try {
                             if (window.api && window.api.downloadMediaFile) {
                                 const cleanName = (cloudItem.name || 'image').replace(/[^a-zA-Z0-9.\-_]/g, '_');
                                 newLocalUrl = await window.api.downloadMediaFile(cloudUrl, `sync_${cleanName}`);
                             }
                         } catch {
                             // Silent offline fallback for remote image caching
                         }
                     }
                  }

                  return { 
                    ...cloudItem, 
                    url: newUrl, // Preserve fallback url if needed
                    imageUrl: cloudUrl || cloudItem.imageUrl || (newUrl?.startsWith('http') ? newUrl : null),
                    localUrl: newLocalUrl, // The actual offline path
                    path: newPath,
                    localPreview: localMatch ? (localMatch.localPreview || newLocalUrl) : newLocalUrl
                  };
                }
                return cloudItem;
              }));

              isRemoteUpdate.current = true;
              setPrelistedItems(mergedItems);
              // Update local timestamp
              if (data.lastModified) {
                saveMemory(getMemKey(`queue_modified_${queueMeta.activeId}`), data.lastModified);
                setSyncStatus((prev) => ({ ...prev, [queueMeta.activeId]: 'synced' }));
              }
            };
            
            processMergedItems();
          }
        }
      }, (err) => {
        if (err.code !== 'permission-denied') {
          console.error('[SYNC] Snapshot listener error:', err);
        }
      });
      return () => unsubscribeSnapshot();
    }
  }, [user, queueMeta.activeId, getMemKey]);

  // Persistence Effect — always save locally, auto-sync to Firestore if cloud sync is enabled
  useEffect(() => {
    if (isRemoteUpdate.current) {
      isRemoteUpdate.current = false;
      return;
    }

    // Always save to localStorage (backup + offline)
    saveMemory(getMemKey(`queue_items_${queueMeta.activeId}`), prelistedItems);

    if (user && settings.cloudSyncEnabled !== false) {
      // Auto Cloud Sync is ON in settings: Debounced auto-save to cloud
      setSyncStatus((prev) => ({ ...prev, [queueMeta.activeId]: 'saving' }));
      const timer = setTimeout(async () => {
        try {
          if (!activeQueueInfo) return;
          const queueRef = doc(db, "users", user.uid, "queues", queueMeta.activeId);
          const now = new Date().toISOString();
          const cloudItems = sanitizeItemsForCloud(prelistedItems);
          await setDoc(queueRef, {
            name: activeQueueInfo.name,
            items: cloudItems,
            lastModified: now,
          }, { merge: true });
          saveMemory(getMemKey(`queue_modified_${queueMeta.activeId}`), now);
          setSyncStatus((prev) => ({ ...prev, [queueMeta.activeId]: 'synced' }));
          toast.success(`"${activeQueueInfo.name}" auto-synced to cloud`, {
            id: "playlist-auto-sync",
            duration: 2000,
          });
          fetchCloudPlaylists(user.uid);
        } catch (err) {
          console.error('[AUTO-SYNC] Failed:', err);
          setSyncStatus((prev) => ({ ...prev, [queueMeta.activeId]: 'unsynced' }));
        }
      }, 1500);

      return () => clearTimeout(timer);
    } else {
      // Auto Cloud Sync is OFF in settings: User needs manual save button shown in orange
      if (user) {
        setSyncStatus((prev) => ({ ...prev, [queueMeta.activeId]: 'unsynced' }));
      } else {
        setSyncStatus((prev) => ({ ...prev, [queueMeta.activeId]: 'local' }));
      }
    }
  }, [prelistedItems, user, queueMeta.activeId, settings.cloudSyncEnabled, activeQueueInfo, getMemKey, fetchCloudPlaylists]);

  // ---- Queue Management Functions ----
  const getUniqueQueueName = useCallback((baseName, existingQueues) => {
    let finalName = baseName || 'New Queue';
    if (!existingQueues.some(q => q.name.toLowerCase() === finalName.toLowerCase())) {
      return finalName;
    }
    
    let counter = 1;
    let testName = `${finalName}_${counter}`;
    while (existingQueues.some(q => q.name.toLowerCase() === testName.toLowerCase())) {
      counter++;
      testName = `${finalName}_${counter}`;
    }
    return testName;
  }, []);

  const createQueue = useCallback((name, syncEnabled = false) => {
    const uniqueName = getUniqueQueueName(name, queueMeta.queues);
    const newId = `q_${Date.now()}`;
    // Save current items before switching
    saveMemory(getMemKey(`queue_items_${queueMeta.activeId}`), prelistedItems);
    // Auto-enable sync when user is logged in
    const shouldSync = user ? true : syncEnabled;
    // Update meta
    setQueueMeta(prev => ({
      activeId: newId,
      queues: [...prev.queues, { id: newId, name: uniqueName, syncEnabled: shouldSync }]
    }));
    // Load empty queue
    setPrelistedItems([]);
    setPrelistActiveId(null);
  }, [queueMeta, prelistedItems, user, getMemKey, getUniqueQueueName]);

  const copyQueue = useCallback((id) => {
    const queueToCopy = queueMeta.queues.find(q => q.id === id);
    if (!queueToCopy) return;

    const newId = `q_${Date.now() + 1}`;
    const baseCopyName = `${queueToCopy.name}_copy`;
    const uniqueName = getUniqueQueueName(baseCopyName, queueMeta.queues);

    // Load items of the queue to copy
    // If it's the active queue, use current prelistedItems, otherwise load from memory
    const itemsToCopy = id === queueMeta.activeId 
      ? prelistedItems 
      : loadMemory(getMemKey(`queue_items_${id}`), []).filter(item => {
          if (item.type === 'file' && item.url && item.url.startsWith('blob:')) return false;
          return true;
        });

    // Save items to the new queue ID
    saveMemory(getMemKey(`queue_items_${newId}`), itemsToCopy);

    setQueueMeta(prev => ({
      ...prev,
      queues: [...prev.queues, { 
        id: newId, 
        name: uniqueName, 
        syncEnabled: user ? true : (queueToCopy.syncEnabled || false)
      }]
    }));

    toast.success(`Copied: ${uniqueName}`);
  }, [queueMeta, prelistedItems, getMemKey, getUniqueQueueName, user]);

  const switchQueue = useCallback((id) => {
    if (id === queueMeta.activeId) return;
    // Save current items
    saveMemory(getMemKey(`queue_items_${queueMeta.activeId}`), prelistedItems);
    // Load target queue items
    const loaded = loadMemory(getMemKey(`queue_items_${id}`), []).filter(item => {
      if (item.type === 'file' && item.url && item.url.startsWith('blob:')) return false;
      return true;
    });
    setPrelistedItems(loaded);
    setQueueMeta(prev => ({ ...prev, activeId: id }));
    setPrelistActiveId(null);
  }, [queueMeta.activeId, prelistedItems, getMemKey]);

  const deleteQueue = useCallback((id) => {
    if (queueMeta.queues.length <= 1) return; // Can't delete last queue
    const remaining = queueMeta.queues.filter(q => q.id !== id);
    const newActiveId = id === queueMeta.activeId ? remaining[0].id : queueMeta.activeId;

    // If deleting active queue, load the new active queue's items
    if (id === queueMeta.activeId) {
      const loaded = loadMemory(getMemKey(`queue_items_${newActiveId}`), []);
      setPrelistedItems(loaded);
      setPrelistActiveId(null);
    }

    // Remove from localStorage
    try { localStorage.removeItem(getMemKey(`queue_items_${id}`)); } catch(e) {}

    // Remove from Firestore if user is logged in
    if (user) {
      const queueRef = doc(db, "users", user.uid, "queues", id);
      deleteDoc(queueRef).catch(() => {});
    }

    setQueueMeta({ activeId: newActiveId, queues: remaining });
  }, [queueMeta, prelistedItems, user, getMemKey]);

  const renameQueue = useCallback((id, newName) => {
    setQueueMeta(prev => ({
      ...prev,
      queues: prev.queues.map(q => q.id === id ? { ...q, name: newName } : q)
    }));
  }, []);

  const toggleQueueSync = useCallback((id) => {
    setQueueMeta(prev => ({
      ...prev,
      queues: prev.queues.map(q => q.id === id ? { ...q, syncEnabled: !q.syncEnabled } : q)
    }));
  }, []);

  const addToRecent = useCallback((book, chapter, verse) => {
    setRecent((prev) => {
      const ref = `${book} ${chapter}:${verse}`;
      // Remove existing duplication (move to top)
      const filtered = prev.filter((r) => r !== ref);
      return [ref, ...filtered].slice(0, 100);
    });
  }, []);

  // ---- bible data + selection state + loaders
  const {
    nkjvData,
    englishBible,
    tamilBookData,
    booksList,
    selectedBook,
    setSelectedBook,
    selectedChapter,
    setSelectedChapter,
    selectedVerse,
    setSelectedVerse,
    getEnglishVerse,
    getTamilVerse,
    chapterCountForSelectedBook,
    verseCountForSelectedChapter,
    versesLoading,
    versesError,
    loadInitialKJV, // called on mount
    loadTamilForBook,
  } = useBible();

  // ---- Verse Issue Reporting Hook ----
  const { verseIssueMap, refreshIssues } = useVerseIssues(selectedBook, selectedChapter);

  const handleReportVerse = useCallback((book, chapter, verse, version = 'NKJV') => {
    setReportDialogVerse({ book, chapter, verse, version });
  }, []);

  // Auto-revert font offsets when navigating to a different verse
  useEffect(() => {
    setSettings(prev => {
      if (prev.tamilFontOffset === 0 && prev.englishFontOffset === 0) return prev;
      return { ...prev, tamilFontOffset: 0, englishFontOffset: 0 };
    });
  }, [selectedBook, selectedChapter, selectedVerse]);

  const presentationOpenedRef = useRef(false);
  // Remembers the last Playlist poster/slide shown so Song lyrics sit above it;
  // pressing Esc/Close while a Song is live instantly drops back to this poster!
  const savedBackdropPayloadRef = useRef(null);
  const [backdropLabel, setBackdropLabel] = useState("");

  // ---- presentation (IPC) helpers
  const { sendToPresentation: rawSendToPresentation, rePresentWithSettings } =
    usePresentation({
      getTamilVerse,
      getEnglishVerse,
    });

  // Wrapped sender that marks the presentation as "active" and tracks Playlist backdrop underneath Songs
  const sendToPresentation = useCallback((params) => {
    presentationOpenedRef.current = true;
    if (params && !params.isBlank && !params.isSongSlide) {
      if (params.viewMode === "prelist") {
        savedBackdropPayloadRef.current = params;
        const lbl =
          params.fileData?.name ||
          params.name ||
          params.index ||
          (params.type === "custom" ? "Custom Slide" : "Poster");
        setBackdropLabel(String(lbl).slice(0, 32));
      } else if (params.viewMode === "bible" || !params.viewMode) {
        savedBackdropPayloadRef.current = null;
        setBackdropLabel("");
      }
    }
    rawSendToPresentation(params);
  }, [rawSendToPresentation]);



  // ---- search helpers
  const {
    search,
    setSearch,
    handleSearch,
    parseReference,
    findBook, // from useSearch
    showInputError,
  } = useSearch({
    getBibleSource: () => nkjvData || englishBible,
    setSelectedBook,
    setSelectedChapter,
    setSelectedVerse,
    sendToPresentation,
    loadTamilForBook,
    selectedBook,
    addToRecent, // pass callback
    settings,
  });

  // Refs used for scroll-to-selected behavior (kept same names)
  const bookScrollRef = useRef(null);
  const chapterScrollRef = useRef(null);
  const verseScrollRef = useRef(null);
  const recentScrollRef = useRef(null);
  const verseTableRef = useRef(null);
  const searchInputRef = useRef(null); // Ref for search input to maintain focus
  const prelistRef = useRef(null);
  const songsRef = useRef(null);

  // load initial data on mount (same behaviour)
  useEffect(() => {
    loadInitialKJV();
    applyThemeGlobals(); // apply initial theme CSS etc.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (selectedBook) {
      loadTamilForBook(selectedBook);
    }
  }, [selectedBook]);

  // smoothing scroll handlers are still inside App (they use refs)
  function smoothScrollToSelected(ref, selector) {
    if (!ref.current) return;
    const container = ref.current;
    const target = container.querySelector(selector);
    if (!target) return;

    container.scrollTo({
      top:
        target.offsetTop - container.clientHeight / 2 + target.clientHeight / 2,
      behavior: "smooth",
    });
  }

  useEffect(() => {
    smoothScrollToSelected(bookScrollRef, `.book-item.selected`);
  }, [selectedBook]);

  // ---- GLOBAL KEYBOARD NAVIGATION FOR PLAYLIST ----
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (activeTab !== "prelisted") return;
      
      const tag = document.activeElement?.tagName;
      const isCE = document.activeElement?.contentEditable === "true";
      if (tag === "INPUT" || tag === "TEXTAREA" || isCE) {
        return;
      }

      const keys = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Enter", " ", "Escape"];
      if (keys.includes(e.key)) {
        if (e.key !== "Escape") e.preventDefault();
        
        if (["ArrowDown", "ArrowRight"].includes(e.key)) {
          prelistRef.current?.goNext();
        } else if (["ArrowUp", "ArrowLeft"].includes(e.key)) {
          prelistRef.current?.goPrev();
        } else if (e.key === "Enter" || e.key === " ") {
          prelistRef.current?.presentActive();
        } else if (e.key === "Escape") {
          handleClosePresentation();
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [activeTab]);

  useEffect(() => {
    smoothScrollToSelected(chapterScrollRef, `.chapter-item.selected`);
  }, [selectedChapter]);

  useEffect(() => {
    smoothScrollToSelected(verseScrollRef, `.verse-item.selected`);
  }, [selectedVerse]);

  useEffect(() => {
    smoothScrollToSelected(verseTableRef, `tr[data-vn="${selectedVerse}"]`);
  }, [selectedBook, selectedChapter, selectedVerse]);

  // Focus search input when switching to bible tab
  useEffect(() => {
    if (activeTab === 'bible') {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  }, [activeTab]);

  // Handle live preview: auto-update presentation when visual settings change
  // presentationOpenedRef prevents the window from auto-opening on app start.

  // Helper: returns settings with font offsets zeroed (used when presenting a new verse)
  const zeroedSettings = useCallback((s) => ({
    ...s,
    tamilFontOffset: 0,
    englishFontOffset: 0,
    indexFontOffset: 0,
  }), []);

  // Helper: reset font offset UI values to 0
  const resetFontOffsets = useCallback(() => {
    setSettings(prev => ({ ...prev, tamilFontOffset: 0, englishFontOffset: 0, indexFontOffset: 0 }));
  }, []);

  // When user manually adjusts font offsets, background opacity, ref underline, or canvas dimensions in settings, update live presentation instantly
  const liveSyncKey = [
    settings.tamilFontOffset,
    settings.englishFontOffset,
    settings.indexFontOffset,
    settings.presentationBgOpacity,
    settings.presentationBgFit,
    settings.refUnderlineColor,
    settings.refUnderlineOpacity,
    settings.presentationDimensions?.preset,
    settings.presentationDimensions?.width,
    settings.presentationDimensions?.height,
    settings.lowerThirdTemplate,
    JSON.stringify(settings.lowerThirdTextPos || null),
    settings.lowerThirdBgType,
    settings.lowerThirdBgColor,
    settings.lowerThirdBgOpacity,
    settings.lowerThirdBgImage,
    settings.lowerThirdTextColor,
    settings.lowerThirdLanguage,
    settings.verseLtBgColor,
    settings.verseLtBorderColor,
    settings.verseLtTextColor,
    settings.verseLtBgOpacity,
    settings.verseLtSidePad,
    settings.verseLtBottomPad,
  ].join("|");
  useEffect(() => {
    if (!presentationOpenedRef.current) return;
    rePresentWithSettings({ ...settings, enableTransition: false });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSyncKey]);

  // Handle blank presentation toggle
  const handleBlankPresentation = useCallback(async () => {
    setIsBlankMode(true);
    presentationOpenedRef.current = true;
    // Open presentation window first
    if (window.api.openPresentation) {
      await window.api.openPresentation();
    }
    // Send blank payload with current background settings (allows background image)
    setTimeout(() => {
      window.electron.sendPresentation?.({
        isBlank: true,
        ...settings,
      });
    }, 150);
  }, [settings]);

  // Returns true if a live Song overlay was dismissed back to the Playlist poster underneath
  const handleExitSongOverlay = useCallback(() => {
    const isSongLive = Boolean(songsRef.current?.isPresenting?.());
    const backdrop = savedBackdropPayloadRef.current;
    if (isSongLive && backdrop) {
      songsRef.current?.clearLive?.();
      rawSendToPresentation({
        ...backdrop,
        settings: {
          ...(backdrop.settings || settings),
          enableTransition: false,
        },
      });
      toast(`↩ Back to ${backdropLabel || "poster"}`, { id: "restore-backdrop", duration: 1800 });
      return true;
    }
    return false;
  }, [rawSendToPresentation, settings, backdropLabel]);

  const handleClosePresentation = useCallback(() => {
    // If a Song is live over a Playlist poster, 1st Close returns to the poster!
    if (handleExitSongOverlay()) return;
    setIsBlankMode(false);
    presentationOpenedRef.current = false;
    savedBackdropPayloadRef.current = null;
    setBackdropLabel("");
    // Send a message to fade out the body before closing
    window.electron.sendPresentation?.({ fadeOutOnly: true });
    window.electron.sendVideoCommand?.({ action: "pause", isPlaying: false });
    setTimeout(() => {
      window.api.closePresentation?.();
    }, 250);
  }, [handleExitSongOverlay]);

  // Navigation handlers as callbacks so they can be reused by buttons and IPC
  const handleNext = useCallback(() => {
    // If a Song is actively presenting, arrow keys keep advancing the Song even if user switched to Bible/Settings
    if (songsRef.current?.isPresenting?.() && activeTab !== 'prelisted') {
      songsRef.current.goNext();
      return;
    }
    if (activeTab === 'songs' && songsRef.current) {
      songsRef.current.goNext();
      return;
    }
    if (activeTab === 'prelisted' && prelistRef.current) {
      prelistRef.current.goNext();
      return;
    }
    if (isBlankMode) return;
    
    const source = nkjvData || englishBible;
    if (!source) return;
    const book = source.books.find((b) => b.name === selectedBook);
    if (!book) return;
    const chIndex = book.chapters.findIndex((c) => +c.chapter === +selectedChapter);
    const chObj = book.chapters[chIndex];
    if (!chObj) return;

    let nextV = Number(selectedVerse) + 1;
    let nextC = selectedChapter;

    if (nextV > chObj.verses.length) {
      if (chIndex < book.chapters.length - 1) {
        nextC = +book.chapters[chIndex + 1].chapter;
        nextV = 1;
      } else {
        return; // stay at end
      }
    }

    setSelectedChapter(nextC);
    setSelectedVerse(nextV);
    presentationOpenedRef.current = true;
    resetFontOffsets(); // Reset per-verse offset in UI before sending
    sendToPresentation({
      selectedBook,
      selectedChapter: nextC,
      selectedVerse: nextV,
      settings: zeroedSettings(settings),
    });
    // Note: Arrow navigation intentionally does NOT add to recent list
  }, [
    activeTab,
    isBlankMode,
    selectedBook,
    selectedChapter,
    selectedVerse,
    nkjvData,
    englishBible,
    sendToPresentation,
    settings,
    zeroedSettings,
    resetFontOffsets,
  ]);

  const handlePrev = useCallback(() => {
    if (songsRef.current?.isPresenting?.() && activeTab !== 'prelisted') {
      songsRef.current.goPrev();
      return;
    }
    if (activeTab === 'songs' && songsRef.current) {
      songsRef.current.goPrev();
      return;
    }
    if (activeTab === 'prelisted' && prelistRef.current) {
      prelistRef.current.goPrev();
      return;
    }
    if (isBlankMode) return;

    const source = nkjvData || englishBible;
    if (!source) return;
    const book = source.books.find((b) => b.name === selectedBook);
    if (!book) return;
    const chIndex = book.chapters.findIndex((c) => +c.chapter === +selectedChapter);
    
    let prevV = Number(selectedVerse) - 1;
    let prevC = selectedChapter;

    if (prevV < 1) {
      if (chIndex > 0) {
        const prevCh = book.chapters[chIndex - 1];
        prevC = +prevCh.chapter;
        prevV = prevCh.verses.length || 1;
      } else {
        return; // stay at start
      }
    }

    setSelectedChapter(prevC);
    setSelectedVerse(prevV);
    presentationOpenedRef.current = true;
    resetFontOffsets(); // Reset per-verse offset in UI before sending
    sendToPresentation({
      selectedBook,
      selectedChapter: prevC,
      selectedVerse: prevV,
      settings: zeroedSettings(settings),
    });
    // Note: Arrow navigation intentionally does NOT add to recent list
  }, [
    activeTab,
    isBlankMode,
    selectedBook,
    selectedChapter,
    selectedVerse,
    nkjvData,
    englishBible,
    sendToPresentation,
    settings,
    zeroedSettings,
    resetFontOffsets,
  ]);

  const handleNextBible = useCallback(() => {
    setIsBlankMode(false);
    const source = nkjvData || englishBible;
    if (!source) return;
    const book = source.books.find((b) => b.name === selectedBook);
    if (!book) return;
    const chIndex = book.chapters.findIndex((c) => +c.chapter === +selectedChapter);
    const chObj = book.chapters[chIndex];
    if (!chObj) return;

    let nextV = Number(selectedVerse) + 1;
    let nextC = selectedChapter;

    if (nextV > chObj.verses.length) {
      if (chIndex < book.chapters.length - 1) {
        nextC = +book.chapters[chIndex + 1].chapter;
        nextV = 1;
      } else {
        return;
      }
    }

    setSelectedChapter(nextC);
    setSelectedVerse(nextV);
    presentationOpenedRef.current = true;
    resetFontOffsets();
    sendToPresentation({
      selectedBook,
      selectedChapter: nextC,
      selectedVerse: nextV,
      settings: zeroedSettings(settings),
    });
  }, [selectedBook, selectedChapter, selectedVerse, nkjvData, englishBible, sendToPresentation, settings, zeroedSettings, resetFontOffsets]);

  const handlePrevBible = useCallback(() => {
    setIsBlankMode(false);
    const source = nkjvData || englishBible;
    if (!source) return;
    const book = source.books.find((b) => b.name === selectedBook);
    if (!book) return;
    const chIndex = book.chapters.findIndex((c) => +c.chapter === +selectedChapter);

    let prevV = Number(selectedVerse) - 1;
    let prevC = selectedChapter;

    if (prevV < 1) {
      if (chIndex > 0) {
        const prevCh = book.chapters[chIndex - 1];
        prevC = +prevCh.chapter;
        prevV = prevCh.verses.length || 1;
      } else {
        return;
      }
    }

    setSelectedChapter(prevC);
    setSelectedVerse(prevV);
    presentationOpenedRef.current = true;
    resetFontOffsets();
    sendToPresentation({
      selectedBook,
      selectedChapter: prevC,
      selectedVerse: prevV,
      settings: zeroedSettings(settings),
    });
  }, [selectedBook, selectedChapter, selectedVerse, nkjvData, englishBible, sendToPresentation, settings, zeroedSettings, resetFontOffsets]);

  // ---- navigation (arrow keys, external prev/next)
  useNavigation({
    selectedBook,
    selectedChapter,
    selectedVerse,
    setSelectedChapter,
    setSelectedVerse,
    getBibleSource: () => nkjvData || englishBible,
    activeTab,
    onNext: handleNext,
    onPrev: handlePrev,
  });

  // Wrapped handleSearch to maintain focus
  const handleSearchWithFocus = useCallback(() => {
    handleSearch();
    setIsBlankMode(false); // Exit blank mode when searching
    // Move cursor out after successful search
    setTimeout(() => {
      searchInputRef.current?.blur();
    }, 50);
  }, [handleSearch]);

  // Handler for adding to prelist queue (passed to useSearch's handleSearch)
  const addToQueue = useCallback(async (book, chapter, verse) => {
    // 1. Fetch Tamil text for this verse specifically
    let tamilText = "";
    try {
      const data = await loadTamilForBook(book);
      tamilText = getTamilVerse(book, chapter, verse, data);
    } catch (err) {
      console.error("Failed to fetch Tamil for queue:", err);
    }

    setPrelistedItems((prev) => [
      ...prev,
      { book, chapter, verse, id: Date.now() + Math.random(), tamilText },
    ]);
    toast.success(`Added ${book} ${chapter}:${verse} to queue`);
  }, []);

  const removeFromQueue = useCallback((id) => {
    setPrelistedItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearQueue = useCallback(() => {
    if (window.confirm("Are you sure you want to clear the queue?")) {
      setPrelistedItems([]);
    }
  }, []);

  const updateQueueItem = useCallback((id, updates) => {
    setPrelistedItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          return { ...item, ...updates };
        }
        return item;
      })
    );
  }, []);

  // Update reference and re-fetch Tamil
  const updateQueueReference = useCallback(async (id, book, chapter, verse) => {
    let tamilText = "";
    try {
      const data = await loadTamilForBook(book);
      tamilText = getTamilVerse(book, chapter, verse, data);
    } catch (err) {
      console.error("Failed to fetch Tamil for queue update:", err);
    }

    setPrelistedItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          // Update ref AND Tamil, clear manual overrides if any (optional, but safer to assume ref change resets content)
          // But we might want to keep highlighting? "Style Only" highlighting depends on content matching?
          // If text changes, highlighting marks might be misaligned. Resetting HTML is safer.
          return {
            ...item,
            book, chapter, verse, tamilText,
            tamilHtml: undefined, englishHtml: undefined
          };
        }
        return item;
      })
    );
  }, []);

  const moveQueueItem = useCallback((fromIndex, toIndex) => {
    setPrelistedItems((prev) => {
      const newItems = [...prev];
      if (fromIndex < 0 || fromIndex >= newItems.length || toIndex < 0 || toIndex >= newItems.length) return prev;

      const [movedItem] = newItems.splice(fromIndex, 1);
      newItems.splice(toIndex, 0, movedItem);
      return newItems;
    });
  }, []);

  const addFileToQueue = useCallback(async (fileObj, insertAfterId = null) => {
    // Guest/offline mode: allow local presentation, skip cloud upload
    const isGuest = !user;

    const newItemId = Date.now() + Math.random();
    const cleanName = fileObj.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    
    const isVideo = (fileObj.type && fileObj.type.startsWith('video')) || /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(fileObj.name || "");

    // Immediate local cache:
    // For videos or any file with native path on disk, use direct file:/// protocol instantly!
    // Never copy or freeze main thread for large (1GB+ / 2hr) video files.
    let immediateLocalUrl = null;
    if (fileObj.path) {
      immediateLocalUrl = `local-file:///${fileObj.path.replace(/\\/g, "/")}`;
    } else if (isVideo) {
      immediateLocalUrl = URL.createObjectURL(fileObj);
    } else if (window.api && window.api.saveMediaFile) {
      immediateLocalUrl = await window.api.saveMediaFile(fileObj.path);
    }

    // Handle videos: Local playback only, no cloud upload, no huge base64 data URLs in localStorage
    if (isVideo) {
      const videoUrl = immediateLocalUrl || URL.createObjectURL(fileObj);
      const computedFileType = fileObj.type || (/\.mkv$/i.test(fileObj.name) ? 'video/x-matroska' : 'video/mp4');
      const newItem = {
        id: newItemId,
        type: 'file',
        name: fileObj.name,
        fileType: computedFileType,
        url: videoUrl,
        localUrl: immediateLocalUrl || videoUrl,
        localPreview: immediateLocalUrl || videoUrl,
        path: fileObj.path || null,
        isLocalOnly: true,
        cloudUploadStatus: 'local-only',
        isLooping: false,
      };

      setPrelistedItems((prev) => {
        if (insertAfterId) {
          const idx = prev.findIndex((item) => item.id === insertAfterId);
          if (idx !== -1) {
            const newArr = [...prev];
            newArr.splice(idx + 1, 0, newItem);
            return newArr;
          }
        }
        return [...prev, newItem];
      });

      toast.success(`Added video "${fileObj.name}" (Local playback only)`);
      return newItemId;
    }

    // Check size limit for images (Cloudinary image limit is 10 MB)
    const isOverCloudLimit = fileObj.size > 10 * 1024 * 1024;
    const initialLocalUrl = immediateLocalUrl || (fileObj.path ? `local-file:///${fileObj.path.replace(/\\/g, '/')}` : (fileObj instanceof Blob ? URL.createObjectURL(fileObj) : null));

    if (isOverCloudLimit) {
      const objUrl = initialLocalUrl || (fileObj instanceof Blob ? URL.createObjectURL(fileObj) : `file:///${(fileObj.path || '').replace(/\\/g, '/')}`);
      const newItem = {
        id: newItemId,
        type: 'file',
        name: fileObj.name,
        fileType: fileObj.type || 'image/png',
        url: objUrl,
        localUrl: initialLocalUrl || objUrl,
        localPreview: initialLocalUrl || objUrl,
        path: fileObj.path || null,
        isLocalOnly: true,
        cloudUploadStatus: 'local-only',
      };

      setPrelistedItems((prev) => {
        if (insertAfterId) {
          const idx = prev.findIndex((item) => item.id === insertAfterId);
          if (idx !== -1) {
            const newArr = [...prev];
            newArr.splice(idx + 1, 0, newItem);
            return newArr;
          }
        }
        return [...prev, newItem];
      });

      toast.success(`Added "${fileObj.name}" for local presentation (>10MB)`);
      return newItemId;
    }

    // Add item immediately to prelist with local URL so playback/preview works with zero lag
    const newItem = {
      id: newItemId,
      type: 'file',
      name: fileObj.name,
      fileType: fileObj.type || 'image/png',
      url: initialLocalUrl || '[uploading]',
      localUrl: initialLocalUrl,
      localPreview: initialLocalUrl,
      path: fileObj.path || null,
      cloudUploadStatus: isGuest ? 'local-only' : 'pending',
    };

    setPrelistedItems((prev) => {
      if (insertAfterId) {
        const idx = prev.findIndex((item) => item.id === insertAfterId);
        if (idx !== -1) {
          const newArr = [...prev];
          newArr.splice(idx + 1, 0, newItem);
          return newArr;
        }
      }
      return [...prev, newItem];
    });

    if (isGuest) {
      toast.success(`Added "${fileObj.name}" (Local only)`);
      return newItemId;
    }

    // Cloudinary Sync: Fetch image by its name. If already available in Cloudinary, don't duplicate; else push the image.
    (async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        updateQueueItem(newItemId, {
          cloudUploadStatus: 'local',
          url: initialLocalUrl || '[local-only]',
        });
        toast(`Saved "${fileObj.name}" locally (offline)`);
        return;
      }
      try {
        const publicId = getCleanImagePublicId(fileObj.name);
        const existingCloudUrl = await checkCloudinaryImageExists(publicId, fileObj.name);

        if (existingCloudUrl) {
          let localUrl = initialLocalUrl;
          if (!localUrl && window.api && window.api.downloadMediaFile) {
            const cleanFileName = fileObj.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
            localUrl = await window.api.downloadMediaFile(existingCloudUrl, `${newItemId}_${cleanFileName}`);
          }

          updateQueueItem(newItemId, {
            url: existingCloudUrl,
            imageUrl: existingCloudUrl,
            localUrl: localUrl || existingCloudUrl,
            cloudUploadStatus: 'success',
          });
          toast.success(`Synced "${fileObj.name}" (reused Cloudinary image)`);
          return;
        }

        // Helper for Cloudinary upload (retries automatically without public_id if preset forbids custom IDs/overwrites)
        const uploadToCloudinary = async (withPublicId) => {
          const uploadUrl = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;
          const fd = new FormData();
          fd.append("file", fileObj);
          fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
          if (withPublicId && publicId) fd.append("public_id", publicId);
          const resp = await fetch(uploadUrl, { method: "POST", body: fd });
          const json = await resp.json().catch(() => ({}));
          return { ok: resp.ok && Boolean(json.secure_url), json };
        };

        let result = await uploadToCloudinary(Boolean(publicId));
        if (!result.ok && publicId) {
          result = await uploadToCloudinary(false);
        }

        if (result.ok) {
          const downloadURL = result.json.secure_url;
          let newLocalUrl = initialLocalUrl;
          if (!newLocalUrl && window.api && window.api.downloadMediaFile) {
            const cleanFileName = fileObj.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
            newLocalUrl = await window.api.downloadMediaFile(downloadURL, `${newItemId}_${cleanFileName}`);
          }

          updateQueueItem(newItemId, {
            url: downloadURL,
            imageUrl: downloadURL,
            localUrl: newLocalUrl || downloadURL,
            cloudUploadStatus: 'success',
          });
          toast.success(`Synced "${fileObj.name}"`);
        } else {
          const reason = result.json?.error?.message || "Upload rejected";
          console.warn("[Cloudinary] Image sync failed:", fileObj?.name, reason);
          updateQueueItem(newItemId, {
            cloudUploadStatus: 'error',
            url: initialLocalUrl || '[upload-failed]',
            imageUrl: '[upload-failed]',
          });
          toast.error(`Image sync failed for "${fileObj.name}": ${reason} (saved locally)`);
        }
      } catch (err) {
        const reason = err?.message || "Network error";
        console.warn("[Cloudinary] Image sync error:", fileObj?.name, reason);
        updateQueueItem(newItemId, {
          cloudUploadStatus: 'error',
          url: initialLocalUrl || '[upload-failed]',
          imageUrl: '[upload-failed]',
        });
        toast.error(`Image sync failed for "${fileObj.name}": ${reason} (saved locally)`);
      }
    })();

    return newItemId;
  }, [user, updateQueueItem]);

  const handlePrelistSearch = useCallback(() => {
    handleSearch(addToQueue);
    // Keep focus
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);
  }, [handleSearch, addToQueue]);


  // Register IPC listeners for keyboard shortcuts & OBS Dock actions
  useEffect(() => {
    const cleanupNext = window.api?.onNavigateNext?.(handleNext);
    const cleanupPrev = window.api?.onNavigatePrev?.(handlePrev);

    return () => {
      cleanupNext?.();
      cleanupPrev?.();
    };
  }, [handleNext, handlePrev]);

  // Sync Bible, active Playlist, and Songs state to OBS Dock server
  const obsSongsStorageKey = user?.uid
    ? `user_${user.uid}_freeshow_songs_v1`
    : "user_guest_freeshow_songs_v1";
  const [obsSongsList, setObsSongsList] = useState(() => loadMemory(obsSongsStorageKey, []));
  const [obsLiveSongId, setObsLiveSongId] = useState(null);
  const [obsLiveSlideId, setObsLiveSlideId] = useState(null);
  const [obsLiveLtSongId, setObsLiveLtSongId] = useState(null);
  const [obsLiveLtSlideId, setObsLiveLtSlideId] = useState(null);

  useEffect(() => {
    const loaded = loadMemory(obsSongsStorageKey, []);
    if (Array.isArray(loaded) && loaded.length > 0) {
      setObsSongsList(loaded);
    } else {
      const fallback = loadMemory("ss_songs_offline_cache_v1", []);
      if (Array.isArray(fallback) && fallback.length > 0) setObsSongsList(fallback);
      window.api?.loadSongsLocal?.().then((diskSongs) => {
        if (Array.isArray(diskSongs) && diskSongs.length > 0) {
          setObsSongsList((prev) => (prev.length > 0 ? prev : diskSongs));
        }
      }).catch(() => {});
    }
  }, [obsSongsStorageKey]);

  useEffect(() => {
    const onSongsUpdated = (ev) => {
      const d = ev?.detail || {};
      if (Array.isArray(d.songs)) setObsSongsList(d.songs);
      if (d.liveSongId !== undefined) setObsLiveSongId(d.liveSongId);
      if (d.liveSlideId !== undefined) setObsLiveSlideId(d.liveSlideId);
      if (d.liveLtSongId !== undefined) setObsLiveLtSongId(d.liveLtSongId);
      if (d.liveLtSlideId !== undefined) setObsLiveLtSlideId(d.liveLtSlideId);
    };
    window.addEventListener("ss-songs-updated", onSongsUpdated);
    return () => window.removeEventListener("ss-songs-updated", onSongsUpdated);
  }, []);

  const stripHtmlForPreview = (val, maxLen = 280) =>
    String(val || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(div|p)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, maxLen);

  const lookupEnglishFallback = useCallback((bookName, chNum, vNum) => {
    if (getEnglishVerse) {
      const hit = getEnglishVerse(bookName, chNum, vNum);
      if (hit) return hit;
    }
    const src = nkjvData || englishBible;
    if (!src?.books || !bookName) return "";
    const b = src.books.find((x) => x.name.toLowerCase() === String(bookName).toLowerCase());
    const c = b?.chapters?.find((x) => Number(x.chapter) === Number(chNum));
    const v = c?.verses?.find((x) => Number(x.verse) === Number(vNum));
    return v ? v.text : "";
  }, [getEnglishVerse, nkjvData, englishBible]);

  const obsChapterCount = chapterCountForSelectedBook();
  const obsVerseCount = verseCountForSelectedChapter();
  const obsPlaylistItems = useMemo(() => (
    (prelistedItems || []).map((it) => {
      const type = it.type || "bible";
      if (type === "file") {
        const rawUrl = it.url || it.imageUrl || it.localUrl || it.localPreview || "";
        const normBundled = String(rawUrl).replace(/\\/g, "/").replace(/^\.\//, "").replace(/^public\//, "");
        const rawFt = String(it.fileType || "").toLowerCase();
        const isVid =
          rawFt.startsWith("video") ||
          /\.(mp4|mkv|webm|mov|avi|m4v|wmv|flv)$/i.test(it.name || it.path || rawUrl || "");
        const fileType = isVid ? "video" : "image";
        const isHttp = /^https?:\/\//i.test(rawUrl);
        const isBundled = /^(templates|wallpapers|\/templates|\/wallpapers)\//i.test(normBundled);
        const isDataImg = /^data:image\//i.test(rawUrl);
        const localPath =
          it.path ||
          (String(rawUrl).startsWith("local-file://") ? rawUrl : "");
        return {
          id: it.id,
          type: "file",
          label: it.name || "Media",
          fileType,
          thumbUrl: isHttp ? rawUrl : (isBundled ? "/" + normBundled.replace(/^\/+/, "") : ""),
          thumbData: isDataImg ? rawUrl : "",
          localPath,
          indexText: "",
          tamilText: "",
          englishText: "",
          previewText: "",
        };
      }
      if (type === "custom") {
        const rawCustom = it.customHtml || it.customText || it.tamilHtml || it.tamilText || it.text || "";
        const st = it.slideStyle && typeof it.slideStyle === "object" ? it.slideStyle : {};
        return {
          id: it.id,
          type: "custom",
          label: it.title || it.name || "Custom Slide",
          indexText: "",
          tamilText: "",
          englishText: "",
          previewText: stripHtmlForPreview(rawCustom, 320),
          slideStyle: {
            bold: typeof st.bold === "boolean" ? st.bold : true,
            italic: Boolean(st.italic),
            underline: Boolean(st.underline),
            textAlign: st.textAlign || "center",
            textColor: st.textColor || "",
          },
        };
      }

      const verseCount =
        it.versesPayload?.length ||
        (String(it.verse || "").split(",").length > 1 ? String(it.verse || "").split(",").length : 1);
      const effectiveLangMode = it.languageMode || (verseCount >= 3 ? "tamil" : "both");
      const isEngOff = effectiveLangMode === "tamil" || it.showEnglish === false || settings?.isEnglishEnabled === false;
      const isTamOff = effectiveLangMode === "english" || it.showTamil === false || settings?.isTamilEnabled === false;

      let tam = it.tamilHtml || it.tamilText || "";
      if (!tam && it.isMulti && it.versesPayload?.length) {
        tam = it.versesPayload.map((v) => `${v.v}. ${v.tam}`).join("\n");
      } else if (!tam && getTamilVerse && it.book) {
        tam = getTamilVerse(it.book, it.chapter, it.verse) || "";
      }
      let eng = it.englishHtml || it.englishText || "";
      if (!eng && it.isMulti && it.versesPayload?.length) {
        eng = it.versesPayload.map((v) => `${v.v}. ${v.eng}`).join("\n");
      } else if (!eng && it.book) {
        eng = lookupEnglishFallback(it.book, it.chapter, it.verse) || "";
      }

      const cleanTam = isTamOff ? "" : stripHtmlForPreview(tam, 260);
      const cleanEng = isEngOff ? "" : stripHtmlForPreview(eng, 260);
      const tamilName = it.book ? getTamilBookName(it.book) : "";
      const refText = it.book
        ? `${tamilName ? tamilName + " " : ""}(${it.book}) ${it.chapter}:${it.verse}`
        : (it.title || "Verse");
      const st = it.slideStyle && typeof it.slideStyle === "object" ? it.slideStyle : {};

      return {
        id: it.id,
        type: "bible",
        label: it.book ? `${it.book} ${it.chapter}:${it.verse}` : (it.title || "Verse"),
        indexText: refText,
        tamilText: cleanTam,
        englishText: cleanEng,
        previewText: [cleanTam, cleanEng].filter(Boolean).join("\n"),
        primaryTranslation: settings?.primaryTranslation ?? "Tamil",
        slideStyle: {
          bold: typeof st.bold === "boolean" ? st.bold : true,
          italic: Boolean(st.italic),
          underline: Boolean(st.underline),
          textAlign: st.textAlign || "center",
          textColor: st.textColor || "",
        },
      };
    })
  ), [
    prelistedItems,
    nkjvData,
    englishBible,
    tamilBookData,
    getTamilVerse,
    lookupEnglishFallback,
    settings?.primaryTranslation,
    settings?.isTamilEnabled,
    settings?.isEnglishEnabled,
  ]);

  const obsLeanSongs = useMemo(() => (
    (obsSongsList || []).map((s) => {
      const base = s.style && typeof s.style === "object" ? s.style : {};
      const ltBase = s.ltStyle && typeof s.ltStyle === "object" ? s.ltStyle : {};
      const rawLtSlides = Array.isArray(s.ltSlides) && s.ltSlides.length > 0
        ? s.ltSlides
        : (() => {
            const out = [];
            for (const sl of s.slides || []) {
              const lines = String(sl.text || "").split("\n").map((l) => l.trim()).filter(Boolean);
              for (let i = 0; i < lines.length; i += 2) {
                out.push({ id: `lt_${sl.id}_${i}`, group: sl.group || "", isInheritedTag: i > 0 || Boolean(sl.isInheritedTag), text: lines.slice(i, i + 2).join("\n") });
              }
            }
            return out;
          })();
      return {
        id: s.id,
        name: s.name || "Untitled Song",
        fileName: s.fileName || "",
        updatedAt: s.updatedAt || "",
        slides: (s.slides || []).map((sl) => {
          const ov = sl.style && typeof sl.style === "object" ? sl.style : {};
          return {
            id: sl.id,
            group: sl.group || "",
            isInheritedTag: Boolean(sl.isInheritedTag),
            text: sl.text || "",
            bold: typeof ov.bold === "boolean" ? ov.bold : typeof base.bold === "boolean" ? base.bold : true,
            italic: typeof ov.italic === "boolean" ? ov.italic : Boolean(base.italic),
            textAlign: ov.textAlign || base.textAlign || "center",
            textColor: ov.textColor !== undefined ? ov.textColor : base.textColor || "",
          };
        }),
        ltSlides: rawLtSlides.map((lt) => {
          const ov = lt.style && typeof lt.style === "object" ? lt.style : {};
          return {
            id: lt.id,
            group: lt.group || "",
            isInheritedTag: Boolean(lt.isInheritedTag),
            text: lt.text || "",
            fontSizeVw: Number.isFinite(Number(lt.fontSizeVw)) && Number(lt.fontSizeVw) > 0 ? Number(lt.fontSizeVw) : (Number(ltBase.fontSizeVw) || 2.1),
            bold: typeof ov.bold === "boolean" ? ov.bold : typeof ltBase.bold === "boolean" ? ltBase.bold : true,
            italic: typeof ov.italic === "boolean" ? ov.italic : Boolean(ltBase.italic),
            textAlign: ov.textAlign || ltBase.textAlign || "center",
            textColor: ov.textColor || ltBase.textColor || "#ffffff",
          };
        }),
      };
    })
  ), [obsSongsList]);

  const obsTheme = useMemo(() => {
    const dims = resolvePresentationDimensions(settings);
    const songBg = resolveSongBgSettings(settings);
    return {
      width: dims.width,
      height: dims.height,
      bgType: settings?.presentationBgType ?? "color",
      bgColor: settings?.presentationBgColor ?? settings?.presentationSolidColor ?? "#000000",
      bgImage: settings?.presentationBgImage ?? "",
      bgFit: settings?.presentationBgFit ?? "fill",
      bgOpacity: settings?.presentationBgOpacity !== undefined ? settings.presentationBgOpacity : 1,
      textColor: settings?.presentationTextColor ?? "#ffffff",
      songBgType: songBg.presentationBgType ?? "color",
      songBgColor: songBg.presentationBgColor ?? "#000000",
      songBgImage: songBg.presentationBgImage ?? "",
      songBgFit: songBg.presentationBgFit ?? "fill",
      songBgOpacity: songBg.presentationBgOpacity !== undefined ? songBg.presentationBgOpacity : 1,
      songTextColor: songBg.presentationTextColor ?? "#ffffff",
      songLtBgType: settings?.songLtBgType ?? "transparent",
      songLtBgColor: settings?.songLtBgColor ?? "#000000",
      songLtBgImage: settings?.songLtBgImage ?? "",
      songLtBgOpacity: settings?.songLtBgOpacity !== undefined ? settings.songLtBgOpacity : 0.72,
      songLtHeight: settings?.songLtHeight ?? 11,
      songLtBottomPad: settings?.songLtBottomPad ?? 8,
      refUnderlineColor: settings?.refUnderlineColor ?? "#b4b4b4",
      refUnderlineOpacity: settings?.refUnderlineOpacity ?? 0.92,
      primaryTranslation: settings?.primaryTranslation ?? "Tamil",
    };
  }, [
    settings?.presentationDimensions?.width,
    settings?.presentationDimensions?.height,
    settings?.presentationBgType,
    settings?.presentationBgColor,
    settings?.presentationSolidColor,
    settings?.presentationBgImage,
    settings?.presentationBgFit,
    settings?.presentationBgOpacity,
    settings?.presentationTextColor,
    settings?.songBgType,
    settings?.songBgColor,
    settings?.songBgImage,
    settings?.songBgFit,
    settings?.songBgOpacity,
    settings?.songLtBgType,
    settings?.songLtBgColor,
    settings?.songLtBgImage,
    settings?.songLtBgOpacity,
    settings?.songLtHeight,
    settings?.songLtBottomPad,
    settings?.refUnderlineColor,
    settings?.refUnderlineOpacity,
    settings?.primaryTranslation,
  ]);

  useEffect(() => {
    if (!window.api?.updateObsState) return;
    window.api.updateObsState({
      booksList,
      selectedBook,
      selectedChapter,
      selectedVerse,
      chapterCount: obsChapterCount,
      verseCount: obsVerseCount,
      isPresenting: Boolean(presentationOpenedRef.current && !isBlankMode),
      isBlank: Boolean(isBlankMode),
      playlistName: activeQueueInfo?.name || "Playlist",
      playlistActiveId: prelistActiveId,
      playlistItems: obsPlaylistItems,
      songs: obsLeanSongs,
      liveSongId: obsLiveSongId,
      liveSlideId: obsLiveSlideId,
      liveLtSongId: obsLiveLtSongId,
      liveLtSlideId: obsLiveLtSlideId,
      theme: obsTheme,
    });
  }, [
    booksList,
    selectedBook,
    selectedChapter,
    selectedVerse,
    obsChapterCount,
    obsVerseCount,
    isBlankMode,
    activeQueueInfo?.name,
    prelistActiveId,
    obsPlaylistItems,
    obsLeanSongs,
    obsLiveSongId,
    obsLiveSlideId,
    obsLiveLtSongId,
    obsLiveLtSlideId,
    obsTheme,
  ]);

  const presentObsSongSlide = useCallback((song, slide) => {
    if (!song || !slide) return;
    setIsBlankMode(false);
    presentationOpenedRef.current = true;
    setObsLiveSongId(song.id);
    setObsLiveSlideId(slide.id);

    const baseStyle = song.style && typeof song.style === "object" ? song.style : {};
    const ov = slide.style && typeof slide.style === "object" ? slide.style : {};
    const text = String(slide.text || "");
    const lineCount = text.split("\n").length;
    const autoVw =
      text.length < 70 && lineCount <= 2
        ? 6.8
        : text.length > 220 || lineCount >= 6
          ? 3.8
          : text.length > 130 || lineCount >= 4
            ? 4.6
            : 5.5;
    const fontVw =
      Number.isFinite(Number(slide.fontSizeVw)) && Number(slide.fontSizeVw) > 0
        ? Number(slide.fontSizeVw)
        : Number.isFinite(Number(baseStyle.fontSizeVw)) && Number(baseStyle.fontSizeVw) > 0
          ? Number(baseStyle.fontSizeVw)
          : autoVw;

    const trType = settings?.transitionType || "fade";
    const trDur = Number.isFinite(Number(settings?.transitionDuration)) ? Number(settings.transitionDuration) : 300;
    const useTr = settings?.enableTransition !== false && trType !== "none" && trDur > 0;

    const html = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, "<br/>");

    const songBgSettings = resolveSongBgSettings(settings);
    sendToPresentation({
      viewMode: "prelist",
      type: "custom",
      customHtml: html,
      customFontSize: `${fontVw}vw`,
      transitionType: trType,
      transitionDuration: trDur,
      slideStyle: {
        fontFamily: ov.fontFamily || baseStyle.fontFamily || '"TamilBibleFont", Arial, sans-serif',
        englishFontFamily: ov.fontFamily || baseStyle.fontFamily || '"TamilBibleFont", Arial, sans-serif',
        bold: typeof ov.bold === "boolean" ? ov.bold : typeof baseStyle.bold === "boolean" ? baseStyle.bold : true,
        italic: typeof ov.italic === "boolean" ? ov.italic : Boolean(baseStyle.italic),
        underline: typeof ov.underline === "boolean" ? ov.underline : Boolean(baseStyle.underline),
        textAlign: ov.textAlign || baseStyle.textAlign || "center",
        lineHeight: ov.lineHeight || baseStyle.lineHeight || 1.3,
        textColor: ov.textColor !== undefined ? ov.textColor : baseStyle.textColor || null,
        textBox: { vAlign: ov.vAlign || baseStyle.vAlign || "center" },
      },
      settings: {
        ...songBgSettings,
        presentationLayout: "fullscreen",
        enableTransition: useTr,
        transitionType: trType,
        transitionDuration: trDur,
      },
    });

    try {
      window.dispatchEvent(
        new CustomEvent("ss-obs-song-presented", {
          detail: { songId: song.id, slideId: slide.id },
        })
      );
    } catch {}
  }, [settings, sendToPresentation]);

  const presentObsSongLtSlide = useCallback((song, ltSlide) => {
    if (!song || !ltSlide) return;
    const text = String(ltSlide.text || "");
    const html = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, "<br/>");
    const fontVw = Number.isFinite(Number(ltSlide.fontSizeVw)) && Number(ltSlide.fontSizeVw) > 0 ? Number(ltSlide.fontSizeVw) : 2.1;
    sendToPresentation({
      isSongSlide: true,
      isSongLowerThird: true,
      viewMode: "prelist",
      type: "custom",
      presentationLayout: "lowerThird",
      lowerThirdTemplate: "song",
      customHtml: html,
      customFontSize: `${fontVw}vw`,
      slideStyle: {
        fontFamily: '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif',
        bold: ltSlide.bold !== false,
        italic: Boolean(ltSlide.italic),
        textAlign: ltSlide.textAlign || "center",
        textColor: ltSlide.textColor || "#ffffff",
      },
      settings: {
        ...settings,
        presentationLayout: "lowerThird",
        lowerThirdTemplate: "song",
        showLowerThirdWindow: true,
        enableTransition: settings?.enableTransition !== false,
        transitionType: settings?.transitionType || "fade",
        transitionDuration: Number(settings?.transitionDuration) || 300,
      },
    });
    setObsLiveLtSongId(song.id);
    setObsLiveLtSlideId(ltSlide.id);
  }, [settings, sendToPresentation]);

  const presentObsPlaylistItem = useCallback((item) => {
    if (!item) return;
    setIsBlankMode(false);
    setPrelistActiveId(item.id);

    if (item.type === "file") {
      const streamUrl = toStreamableMediaUrl(
        item.url || item.imageUrl || item.localUrl || item.localPreview,
        item.path
      );
      sendToPresentation({
        viewMode: "prelist",
        type: "file",
        fileData: {
          url: streamUrl,
          fileType: item.fileType,
          name: item.name,
          localPreview: streamUrl,
        },
        currentTime: item.currentTime || 0,
        isPlaying: item.isPlaying === true,
        volume: item.volume !== undefined ? item.volume : 1,
        isMuted: item.isMuted !== undefined ? item.isMuted : false,
        isLooping: item.isLooping === true,
        settings,
      });
      return;
    }

    if (item.type === "custom") {
      sendToPresentation({
        viewMode: "prelist",
        type: "custom",
        customHtml: item.customHtml || item.customText || item.tamilHtml || item.tamilText || item.text || "",
        customFontSize: item.customFontSize || "7vw",
        layoutOverrides: item.layoutOverrides || null,
        slideStyle: item.slideStyle || null,
        settings: {
          ...settings,
          presentationLayout: "fullscreen",
        },
      });
      return;
    }

    const verseCount = item.versesPayload?.length || (String(item.verse || "").split(",").length > 1 ? String(item.verse || "").split(",").length : 1);
    const effectiveLangMode = item.languageMode || (verseCount >= 3 ? "tamil" : "both");
    const isEnglishDisabled = effectiveLangMode === "tamil" || item.showEnglish === false;
    const isTamilDisabled = effectiveLangMode === "english" || item.showTamil === false;

    let finalTamil = item.tamilHtml || item.tamilText || "";
    if (!finalTamil && item.isMulti && item.versesPayload?.length) {
      finalTamil = item.versesPayload.map((v) => `${v.v}. ${v.tam}`).join("<br/>");
    } else if (!finalTamil && getTamilVerse && item.book) {
      finalTamil = getTamilVerse(item.book, item.chapter, item.verse);
    }

    let finalEnglish = item.englishHtml || item.englishText || "";
    if (!finalEnglish && item.isMulti && item.versesPayload?.length) {
      finalEnglish = item.versesPayload.map((v) => `${v.v}. ${v.eng}`).join("<br/>");
    } else if (!finalEnglish && item.book) {
      finalEnglish = lookupEnglishFallback(item.book, item.chapter, item.verse);
    }

    const tamilName = getTamilBookName(item.book);
    sendToPresentation({
      selectedBook: item.book,
      selectedChapter: item.chapter,
      selectedVerse: item.verse,
      tamilText: isTamilDisabled ? "" : finalTamil,
      englishText: isEnglishDisabled ? "" : finalEnglish,
      settings: {
        ...settings,
        presentationLayout: "fullscreen",
        isEnglishEnabled: isEnglishDisabled ? false : (settings?.isEnglishEnabled ?? true),
        isTamilEnabled: isTamilDisabled ? false : (settings?.isTamilEnabled ?? true),
      },
      index: `${tamilName} (${item.book}) ${item.chapter}:${item.verse}`,
      viewMode: "prelist",
      fontSizeOffset: item.fontSizeOffset || 0,
      layoutOverrides: item.layoutOverrides || null,
      slideStyle: item.slideStyle || null,
    });
  }, [settings, sendToPresentation, getTamilVerse, lookupEnglishFallback]);

  // Handle commands coming from OBS Dock
  useEffect(() => {
    if (!window.api?.onObsAction) return;
    const cleanupObs = window.api.onObsAction((action) => {
      if (!action || !action.type) return;
      if (action.type === "selectBook" && action.book) {
        setSelectedBook(action.book);
      } else if (action.type === "selectChapter" && action.chapter) {
        setSelectedChapter(Number(action.chapter));
      } else if (action.type === "selectVerse" && action.verse) {
        const v = Number(action.verse);
        setIsBlankMode(false);
        setSelectedVerse(v);
        addToRecent(selectedBook, selectedChapter, v);
        resetFontOffsets?.();
        sendToPresentation({
          selectedBook,
          selectedChapter,
          selectedVerse: v,
          settings: zeroedSettings ? zeroedSettings(settings) : settings,
        });
      } else if (action.type === "selectPlaylistItem" && action.id) {
        const found = (prelistedItems || []).find((it) => it.id === action.id);
        if (found) presentObsPlaylistItem(found);
      } else if (action.type === "prevPlaylistItem" || action.type === "nextPlaylistItem") {
        const items = prelistedItems || [];
        if (items.length === 0) return;
        const idx = items.findIndex((it) => it.id === prelistActiveId);
        let nextIdx = idx === -1 ? 0 : (action.type === "nextPlaylistItem" ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1));
        presentObsPlaylistItem(items[nextIdx]);
      } else if (action.type === "selectSongLtSlide" && action.songId && action.slideId) {
        const song = (obsLeanSongs || []).find((s) => s.id === action.songId);
        const lt = song?.ltSlides?.find((x) => x.id === action.slideId);
        if (song && lt) presentObsSongLtSlide(song, lt);
      } else if (action.type === "prevSongLtSlide" || action.type === "nextSongLtSlide") {
        const song = (obsLeanSongs || []).find((s) => s.id === obsLiveLtSongId) || obsLeanSongs?.[0];
        if (!song?.ltSlides?.length) return;
        const idx = song.ltSlides.findIndex((x) => x.id === obsLiveLtSlideId);
        const nextIdx = action.type === "nextSongLtSlide"
          ? (idx === -1 ? 0 : Math.min(song.ltSlides.length - 1, idx + 1))
          : (idx <= 0 ? 0 : idx - 1);
        presentObsSongLtSlide(song, song.ltSlides[nextIdx]);
      } else if (action.type === "selectSongSlide" && action.songId && action.slideId) {
        const song = (obsSongsList || []).find((s) => s.id === action.songId);
        const slide = song?.slides?.find((sl) => sl.id === action.slideId);
        if (song && slide) presentObsSongSlide(song, slide);
      } else if (action.type === "prevSongSlide" || action.type === "nextSongSlide") {
        const song = (obsSongsList || []).find((s) => s.id === obsLiveSongId) || obsSongsList?.[0];
        if (!song?.slides?.length) return;
        const idx = song.slides.findIndex((sl) => sl.id === obsLiveSlideId);
        const nextIdx = action.type === "nextSongSlide"
          ? (idx < 0 ? 0 : Math.min(song.slides.length - 1, idx + 1))
          : (idx <= 0 ? 0 : idx - 1);
        presentObsSongSlide(song, song.slides[nextIdx]);
      } else if (action.type === "search" && action.query) {
        setIsBlankMode(false);
        setSearch(action.query);
        handleSearch(null, action.query);
      } else if (action.type === "prevVerse") {
        handlePrevBible();
      } else if (action.type === "nextVerse") {
        handleNextBible();
      } else if (action.type === "blankPresentation") {
        setObsLiveSongId(null);
        setObsLiveSlideId(null);
        setObsLiveLtSongId(null);
        setObsLiveLtSlideId(null);
        handleBlankPresentation();
      } else if (action.type === "closePresentation") {
        setObsLiveSongId(null);
        setObsLiveSlideId(null);
        setObsLiveLtSongId(null);
        setObsLiveLtSlideId(null);
        handleClosePresentation();
      }
    });
    return () => cleanupObs?.();
  }, [
    selectedBook,
    selectedChapter,
    settings,
    zeroedSettings,
    resetFontOffsets,
    sendToPresentation,
    handleSearch,
    handlePrevBible,
    handleNextBible,
    handleBlankPresentation,
    handleClosePresentation,
    setSelectedBook,
    setSelectedChapter,
    setSelectedVerse,
    setSearch,
    addToRecent,
    prelistedItems,
    prelistActiveId,
    presentObsPlaylistItem,
    obsSongsList,
    obsLeanSongs,
    obsLiveSongId,
    obsLiveSlideId,
    obsLiveLtSongId,
    obsLiveLtSlideId,
    presentObsSongSlide,
    presentObsSongLtSlide,
  ]);

  return (
    <div
      style={{
        height: "100vh",
        minWidth: "960px",
        minHeight: "600px",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        fontFamily: "arial rounded mt",
      }}
    >
      <ChristmasSnowfall theme={theme} />
      <Toaster position="top-right" />
      {/* HEADER BAR */}
      <Header
        theme={theme}
        toggleTheme={toggleTheme}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        openBlankPresentation={handleBlankPresentation}
        closePresentation={handleClosePresentation}
        settings={settings}
        setSettings={setSettings}
        user={user}
      />

      {/* MAIN CONTENT */}
      {activeTab === "bible" && (
        <div
          style={{
            display: "flex",
            width: "100%",
            flex: 1,
            minHeight: 0,
          }}
        >
          {/* Left Sidebar */}
            <div
              style={{
                width: "24%",
                minWidth: "280px",
                maxWidth: "420px",
                background: theme === "dark" ? "#0f0e0eff" : "#fff",
                color: theme === "dark" ? "white" : "black",
                padding: "16px",
                display: "flex",
                flexDirection: "column",
                minHeight: 0,
                overflow: "hidden",
                boxSizing: "border-box",
                borderRight:
                  theme === "dark" ? "1px solid #555" : "1px solid #999",
              }}
            >
              {/* Reference input box (rectangle 1) + Action buttons (rectangle 2) */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  width: "100%",
                  marginBottom: "12px",
                }}
              >
                {/* 1. Reference input box (standalone rectangle) */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    flex: 1,
                    minWidth: "0",
                    height: "34px",
                    borderRadius: "6px",
                    background: theme === "dark" ? "#121212" : "#f8f8f8",
                    border: theme === "dark" ? "1px solid #444" : "1px solid #ccc",
                    boxSizing: "border-box",
                    position: "relative",
                    overflow: "visible",
                    transition: "border-color 0.2s ease, box-shadow 0.2s ease",
                  }}
                  className="search-container"
                >
                  <SantaHat
                    size={27}
                    style={{
                      position: "absolute",
                      top: "-14px",
                      right: "-6px",
                      transform: "rotate(15deg)",
                      zIndex: 4,
                    }}
                  />
                  <SnowBorder
                    theme={theme}
                    height={7}
                    style={{
                      bottom: "0px",
                      borderRadius: "0 0 5px 5px",
                      zIndex: 2,
                    }}
                  />
                  <input
                    ref={searchInputRef}
                    className="search-input"
                    placeholder="Reference jn03 16"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        [
                          "ArrowUp",
                          "ArrowDown",
                          "ArrowLeft",
                          "ArrowRight",
                        ].includes(e.key)
                      ) {
                        e.stopPropagation();
                      }
                      if (e.key === "Enter") handleSearchWithFocus();
                    }}
                    style={{
                      width: "100%",
                      minWidth: "0",
                      height: "100%",
                      border: "none",
                      outline: "none",
                      background: "transparent",
                      color: theme === "dark" ? "white" : "#000",
                      fontSize: "13.5px",
                      fontFamily: "inherit",
                      padding: "0 10px",
                      boxSizing: "border-box",
                    }}
                  />
                </div>

                {/* 2. Action buttons (separate rectangle with no in-between lines) */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "stretch",
                    height: "34px",
                    borderRadius: "6px",
                    background: theme === "dark" ? "#121212" : "#f8f8f8",
                    border: theme === "dark" ? "1px solid #444" : "1px solid #ccc",
                    boxSizing: "border-box",
                    flexShrink: 0,
                  }}
                >
                  {/* Search Icon Button */}
                  <button
                    type="button"
                    title="Search Verse"
                    onClick={handleSearchWithFocus}
                    style={{
                      background: "transparent",
                      border: "none",
                      padding: "0 9px",
                      height: "100%",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: theme === "dark" ? "#bbb" : "#555",
                      transition: "background 0.2s ease, color 0.2s ease",
                      outline: "none",
                      flexShrink: 0,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background =
                        theme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)";
                      e.currentTarget.style.color =
                        theme === "dark" ? "#00ff99" : "#0642bb";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "transparent";
                      e.currentTarget.style.color =
                        theme === "dark" ? "#bbb" : "#555";
                    }}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="11" cy="11" r="8" />
                      <path d="m21 21-4.35-4.35" />
                    </svg>
                  </button>

                  {/* Prev Button */}
                  <button
                    type="button"
                    title="Previous Verse"
                    onClick={handlePrev}
                    style={{
                      background: "transparent",
                      border: "none",
                      padding: "0 9px",
                      height: "100%",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: theme === "dark" ? "#ccc" : "#333",
                      fontSize: "14px",
                      fontWeight: "bold",
                      transition: "background 0.2s ease, color 0.2s ease",
                      outline: "none",
                      flexShrink: 0,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background =
                        theme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)";
                      e.currentTarget.style.color =
                        theme === "dark" ? "#00ff99" : "#0642bb";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "transparent";
                      e.currentTarget.style.color =
                        theme === "dark" ? "#ccc" : "#333";
                    }}
                  >
                    🡨
                  </button>

                  {/* Next Button */}
                  <button
                    type="button"
                    title="Next Verse"
                    onClick={handleNext}
                    style={{
                      background: "transparent",
                      border: "none",
                      padding: "0 9px",
                      height: "100%",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: theme === "dark" ? "#ccc" : "#333",
                      fontSize: "14px",
                      fontWeight: "bold",
                      transition: "background 0.2s ease, color 0.2s ease",
                      outline: "none",
                      flexShrink: 0,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background =
                        theme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)";
                      e.currentTarget.style.color =
                        theme === "dark" ? "#00ff99" : "#0642bb";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "transparent";
                      e.currentTarget.style.color =
                        theme === "dark" ? "#ccc" : "#333";
                    }}
                  >
                    🡪
                  </button>
                </div>
              </div>

              {/* Books / Chapters / Verses lists */}
              <div
                style={{ display: "flex", gap: "10px", flex: 1, minHeight: 0 }}
              >
                <BookList
                  booksList={booksList}
                  selectedBook={selectedBook}
                  setSelectedBook={(b) => {
                    setIsBlankMode(false); // Exit blank mode
                    setSelectedBook(b);
                    setSelectedChapter(1);
                    setSelectedVerse(1);
                  }}
                  bookScrollRef={bookScrollRef}
                  theme={theme}
                />

                <ChapterList
                  count={chapterCountForSelectedBook()}
                  selectedChapter={selectedChapter}
                  setSelectedChapter={(c) => {
                    setIsBlankMode(false); // Exit blank mode
                    setSelectedChapter(c);
                    setSelectedVerse(1);
                  }}
                  chapterScrollRef={chapterScrollRef}
                  theme={theme}
                />

                <VerseList
                  count={verseCountForSelectedChapter()}
                  selectedVerse={selectedVerse}
                  setSelectedVerse={(v) => {
                    setIsBlankMode(false); // Exit blank mode when selecting a verse
                    setSelectedVerse(v);
                    addToRecent(selectedBook, selectedChapter, v);
                  }}
                  verseScrollRef={verseScrollRef}
                  theme={theme}
                  selectedBook={selectedBook}
                  selectedChapter={selectedChapter}
                  sendToPresentation={sendToPresentation}
                  settings={settings}
          setSettings={setSettings}
                  resetFontOffsets={resetFontOffsets}
                  zeroedSettings={zeroedSettings}
                />
              </div>

              {/* Recent list */}
              <div style={{ marginTop: 6 }}>
                <RecentList
                  recent={recent}
                  onSelect={(ref) => {
                    setIsBlankMode(false); // Exit blank mode
                    const parsed = parseReference(ref);
                    if (!parsed) return;
                    const bookName = findBook(parsed.rawBook || parsed.book); // Try both
                    if (!bookName) return;

                    // 1. Update Local State (Scroll to verify) but DO NOT SEND to presentation
                    setSelectedBook(bookName);
                    setSelectedChapter(parsed.chapter);
                    setSelectedVerse(parsed.verse);
                    // No sendToPresentation()
                  }}
                  recentScrollRef={recentScrollRef}
                  theme={theme}
                />
              </div>
            </div>

            {/* Main table area (chapter table) */}
            <div style={{ flex: 1, minWidth: 0, padding: 0 }}>
              <div
                ref={verseTableRef}
                style={{
                  height: "calc(100vh - 75px)",
                  overflowY: "auto",
                  borderTop: "1px solid rgba(255,255,255,0.06)",
                  paddingTop: "6px",
                }}
              >
                <ChapterTable
                  nkjvSource={nkjvData || englishBible}
                  tamilBookData={tamilBookData}
                  selectedBook={selectedBook}
                  selectedChapter={selectedChapter}
                  selectedVerse={selectedVerse}
                  setSelectedVerse={(v) => {
                    setIsBlankMode(false); // Exit blank mode
                    setSelectedVerse(v);
                    addToRecent(selectedBook, selectedChapter, v);
                  }}
                  theme={theme}
                  sendToPresentation={sendToPresentation}
                  verseTableRef={verseTableRef}
                  settings={settings}
          setSettings={setSettings}
                  resetFontOffsets={resetFontOffsets}
                  zeroedSettings={zeroedSettings}
                  getTamilVerse={getTamilVerse}
                  verseIssues={verseIssueMap}
                  onReportVerse={handleReportVerse}
                  user={user}
                />
              </div>
            </div>
        </div>
      )}

      <div style={{
        display: activeTab === "settings" ? "block" : "none",
        background: theme === "dark" ? "#0f0e0eff" : "#fff"
      }}>
        <Settings
          settings={settings}
          setSettings={setSettings}
          user={user}
          theme={theme}
          onShowUpdateModal={(info) => {
            setUpdateInfo(info);
            setShowUpdateModal(true);
          }}
        />
      </div>

      {/* Keep Prelist mounted across tab switches so videos keep playing & zoom/state persists */}
      <div style={{ display: activeTab === "prelisted" ? "block" : "none", flex: 1, minHeight: 0 }}>
        <Prelist
          ref={prelistRef}
          theme={theme}
          handleSearch={handlePrelistSearch}
          handleNext={handleNext}
          handlePrev={handlePrev}
          searchInputRef={searchInputRef}
          prelistedItems={prelistedItems}
          bibleData={nkjvData || englishBible}
          tamilBookData={tamilBookData}
          getTamilVerse={getTamilVerse}
          getEnglishVerse={getEnglishVerse}
          settings={settings}
          setSettings={setSettings}
          removeFromQueue={removeFromQueue}
          clearQueue={clearQueue}
          updateQueueItem={updateQueueItem}
          updateQueueReference={updateQueueReference}
          moveQueueItem={moveQueueItem}
          setPrelistedItems={setPrelistedItems}
          addFileToQueue={addFileToQueue}
          findBook={findBook}
          parseReference={parseReference}
          sendToPresentation={sendToPresentation}
          activeId={prelistActiveId}
          setActiveId={setPrelistActiveId}
          queueMeta={queueMeta}
          activeQueueInfo={activeQueueInfo}
          user={user}
          createQueue={createQueue}
          copyQueue={copyQueue}
          switchQueue={switchQueue}
          deleteQueue={deleteQueue}
          renameQueue={renameQueue}
          toggleQueueSync={toggleQueueSync}
          cloudPlaylists={cloudPlaylists}
          cloudLoading={cloudLoading}
          syncStatus={syncStatus}
          loadCloudPlaylist={loadCloudPlaylist}
          fetchCloudPlaylists={() => user && fetchCloudPlaylists(user.uid)}
          syncQueueNow={syncQueueNow}
          verseIssues={verseIssueMap}
          onReportVerse={handleReportVerse}
        />
      </div>

      {/* Keep Songs mounted across tab switches so zoom, live song pin & background arrow keys persist */}
      <div style={{ display: activeTab === "songs" ? "block" : "none", flex: 1, minHeight: 0 }}>
        <Songs
          ref={songsRef}
          isActiveTab={activeTab === "songs"}
          theme={theme}
          settings={settings}
          user={user}
          sendToPresentation={sendToPresentation}
          openBlankPresentation={handleBlankPresentation}
          closePresentation={handleClosePresentation}
          backdropLabel={backdropLabel}
          onExitSongOverlay={handleExitSongOverlay}
        />
      </div>

      {activeTab === "maintenance" && isMaintenanceAllowed(user) && (
        <BibleMaintenance theme={theme} user={user} />
      )}

      {/* ── Verse Issue Report Dialog ── */}
      <ReportVerseDialog
        isOpen={!!reportDialogVerse}
        onClose={() => setReportDialogVerse(null)}
        book={reportDialogVerse?.book}
        chapter={reportDialogVerse?.chapter}
        verse={reportDialogVerse?.verse}
        bibleVersion={reportDialogVerse?.version || "NKJV"}
        user={user}
        theme={theme}
        onReportSubmitted={refreshIssues}
      />

      {/* ── Auto Update Notification Modal ── */}
      {showUpdateModal && updateInfo && (
        <UpdateNotificationModal
          updateInfo={updateInfo}
          onClose={() => setShowUpdateModal(false)}
          theme={theme}
        />
      )}
    </div>
  );
}
