import axios from 'axios';

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function checkAndRecoverSubscription(activeMember) {
  if (!isPushSupported() || !activeMember) return false;

  // Avoid firing unauthenticated POST requests on startup before household PIN is unlocked
  let hasToken = false;
  try {
    hasToken = Boolean(localStorage.getItem('homesplit_auth_token'));
  } catch (_e) {
    hasToken = false;
  }
  if (!hasToken) return false;

  if (Notification.permission === 'denied') return false;

  try {
    const registration = await navigator.serviceWorker.ready;
    if (!registration || !registration.pushManager) return false;

    const subscription = await registration.pushManager.getSubscription();

    if (subscription) {
      try {
        await axios.post('/api/notifications/subscribe', {
          member_name: activeMember,
          subscription: subscription.toJSON ? subscription.toJSON() : subscription
        });
      } catch (_e) {
        // Non-fatal sync failure
      }
      return true;
    }

    if (Notification.permission === 'granted') {
      try {
        let publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
        if (!publicKey) {
          const { data } = await axios.get('/api/notifications/vapidPublicKey');
          publicKey = data?.publicKey;
        }
        if (!publicKey) return false;

        const convertedVapidKey = urlBase64ToUint8Array(publicKey);
        const newSubscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: convertedVapidKey
        });
        
        await axios.post('/api/notifications/subscribe', {
          member_name: activeMember,
          subscription: newSubscription.toJSON ? newSubscription.toJSON() : newSubscription
        });
        return true;
      } catch (_err) {
        // Gracefully ignore push service DOMException (e.g. headless browsers, incognito, or blocked push service)
        return false;
      }
    }
    
    return false;
  } catch (_error) {
    return false;
  }
}

export async function unsubscribePush(activeMember) {
  if (!isPushSupported()) return false;
  
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    
    if (subscription) {
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();
      
      await axios.post('/api/notifications/unsubscribe', {
        member_name: activeMember,
        endpoint
      });
      return true;
    }
  } catch (_error) {
    // Non-fatal unsubscribe failure
  }
  return false;
}
