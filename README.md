# shkar-sofa

## Firebase sync (optional)

The catalog and owner profile are cached in IndexedDB (with localStorage as a
secondary fallback). To share changes between visitors, create a Firebase
project and enable **Authentication (Email/Password)** and **Cloud Firestore**.
Cloud Storage is optional: inline item images are split across Firestore
`catalog_media` documents when Storage is unavailable. Firebase configuration
is public client configuration, not a place for service-account keys.

Replace the `null` in `firebase-config.js` with your Firebase web app settings
and the email used by the owner account:

```js
window.SH_KAR_SOFA_FIREBASE_CONFIG = {
  ownerEmail: 'owner@example.com',
  firebase: {
    apiKey: 'YOUR_API_KEY',
    authDomain: 'YOUR_PROJECT.firebaseapp.com',
    projectId: 'YOUR_PROJECT_ID',
    storageBucket: 'YOUR_PROJECT.appspot.com', // optional; only used for Cloud Storage uploads
    messagingSenderId: 'YOUR_SENDER_ID',
    appId: 'YOUR_APP_ID'
  }
};
```

The page loads Firebase SDKs only when this configuration is present. Without
it (or when Firebase cannot be reached), the site continues with its local
offline cache. When configured, public visitors receive the catalog and owner
profile from Firestore; if the public catalog document has not been created,
the built-in sofa catalog is shown. Cloud catalog/profile writes require the
owner to sign in with Firebase Authentication; create that user, then use its
UID in the rules below.
The configured `ownerEmail` controls which signed-in account sees the editor.
Use **Publish / Sync to Firebase** in the admin panel to publish the current
catalog and owner profile to Firestore after making local edits.

Apply rules like these in the Firebase consoles, replacing `OWNER_UID` with
the owner's Firebase Authentication UID. Public read access is needed for all
visitors to see the catalog, profile, and uploaded media; writes are restricted
to the owner account. Firestore media chunks must also be readable by visitors
and writable by the owner.

Firestore rules:

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isOwner() {
      return request.auth != null && request.auth.uid == 'OWNER_UID';
    }
    match /catalog/public {
      allow read: if true;
      allow write: if isOwner();
    }
    match /site/profile {
      allow read: if true;
      allow write: if isOwner();
    }
    match /catalog_media/{itemId} {
      allow read: if true;
      allow write: if isOwner();
    }
    match /catalog_media/{itemId}/{subcollection}/{chunkId} {
      allow read: if true;
      allow write: if isOwner();
    }
  }
}
```

Storage rules:

```text
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    function isOwner() {
      return request.auth != null && request.auth.uid == 'OWNER_UID';
    }
    match /catalog/{path=**} {
      allow read: if true;
      allow write: if isOwner()
        && request.resource.size < 100 * 1024 * 1024
        && (request.resource.contentType.matches('image/.*')
          || request.resource.contentType == 'video/mp4');
    }
    match /profile/{path=**} {
      allow read: if true;
      allow write: if isOwner()
        && request.resource.size < 2 * 1024 * 1024
        && request.resource.contentType.matches('image/.*');
    }
  }
}
```

When Cloud Storage is configured, the media editor uploads selected photos and
MP4 files there and Firestore stores the resulting download URLs. Without
Storage, item images are split into Firestore chunks and restored by visitors;
video and profile media still require Storage when they exceed Firestore's
document-size limit.