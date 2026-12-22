# SHKAR SOFA

## ڕێکخستنی Firebase

ئەپەکە تەنها `SHKAR_FIREBASE_CONFIG` لە `firebase-config.js` دەخوێنێتەوە. هیچ password یان service-account key لەم فایلەدا مەخە؛ ڕێساکانی Firebase دەستڕاگەیشتن کۆنترۆڵ دەکەن.

1. لە [Firebase Console](https://console.firebase.google.com/) پڕۆژەیەک دروست بکە، پاشان لە **Project settings → General → Your apps** ئەپی Web زیاد بکە. Firebase config ـی Web لە `firebase-config.js` دابنێ و `YOUR_*` ـەکان بگۆڕە بە نرخەکانی ئەپی خۆت. ناوی گۆڕاوەکە دەبێت `SHKAR_FIREBASE_CONFIG` بێت.
2. لە **Build → Authentication → Get started → Sign-in method**، **Email/Password** چالاک بکە.
3. لە **Build → Firestore Database → Create database**، داتابەیسەکە دروست بکە. لە **Rules** ناوەڕۆکی `firestore.rules` دابنێ و **Publish** بکە.
4. لە **Build → Storage → Get started**، bucket ـی Storage دروست بکە. لە **Rules** ناوەڕۆکی `storage.rules` دابنێ و **Publish** بکە؛ ئەگەر Console مۆڵەتی پەیوەندی Storage بە Firestore داوا کرد، ڕێگەی پێ بدە. `storageBucket` ـی config ـەکەت دەبێت هەمان bucket ـی Console بێت.
5. لە **Authentication → Users → Add user** بەڕێوەبەری یەکەم بە ئیمەیڵ و وشەی نهێنی دروست بکە. UID ـی ئەو بەکارهێنەرە کۆپی بکە. لە **Firestore Database → Data → Start collection**، کۆلێکشنی `admins` و دۆکیومێنتێک بە ناوی UID ـەکە دروست بکە؛ دۆکیومێنتەکە دەتوانێت بەتاڵ بێت. بوونی `admins/{UID}` تەنها نیشانەی مۆڵەتی بەڕێوەبەرە. هەژمارەکانی دواتر لە UI ـەوە خۆتۆمار ناکەن؛ تەنها لە Firebase Console زیاد و پاشان بۆیان دۆکیومێنتی admin دروست بکە.
6. پەڕەکە لە سێرڤەری HTTP/HTTPS میوانداری بکە (نەک `file://`). خاوەن هەژمارەی admin بچێتە ژوورەوە؛ زیادکردن، دەستکاریکردن و سڕینەوەی بەرهەمەکان لە Firestore/Storage پاشەکەوت دەبن و کەتەلۆگی هەموو کڕیاران بە `onSnapshot` ڕاستەوخۆ نوێ دەبێتەوە.

### ڕێساکانی Firestore

ئەم ڕێسایانە کۆپی بکە بۆ **Firestore Database → Rules**. خوێندنەوەی بەرهەم و پڕۆفایلی گشتی بۆ هەمووانە؛ نووسین تەنها بۆ UID ـێکە کە دۆکیومێنتی `admins/{UID}` ـی هەبێت. بەکارهێنەران تەنها دەتوانن دۆکیومێنتی admin ـی خۆیان بخوێننەوە و هیچ کلایەنتێک ناتوانێت admin دروست بکات.

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isAdmin() {
      return request.auth != null
        && exists(/databases/$(database)/documents/admins/$(request.auth.uid));
    }

    match /products/{productId} {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /settings/public {
      allow read: if true;
      allow create, update, delete: if isAdmin();
    }

    match /admins/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid;
      allow write: if false;
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

### ڕێساکانی Storage

ئەم ڕێسایانە کۆپی بکە بۆ **Storage → Rules**. وێنەکان تا 10 MiB، ڤیدیۆکان تا 100 MiB و وێنەی پڕۆفایل تا 5 MiB قبوڵ دەکرێن.

```text
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    function isAdmin() {
      return request.auth != null
        && firestore.exists(/databases/(default)/documents/admins/$(request.auth.uid));
    }

    match /models/{productId}/{kind}/{fileName} {
      allow read: if true;
      allow create, update: if isAdmin()
        && (
          (kind == 'images'
            && request.resource.contentType.matches('image/.*')
            && request.resource.size < 10 * 1024 * 1024)
          ||
          (kind == 'videos'
            && request.resource.contentType.matches('video/(mp4|webm|quicktime)')
            && request.resource.size < 100 * 1024 * 1024)
        );
      allow delete: if isAdmin();
    }

    match /profiles/{uid}/{fileName} {
      allow read: if true;
      allow create, update: if isAdmin()
        && request.auth.uid == uid
        && request.resource.contentType.matches('image/.*')
        && request.resource.size < 5 * 1024 * 1024;
      allow delete: if isAdmin() && request.auth.uid == uid;
    }
  }
}
```

بەرهەمەکان لە `products/{productId}` و پڕۆفایلی گشتی لە `settings/public` هەڵدەگیرێن. فایلەکان لە `models/{productId}/{images|videos}/...` و وێنەی admin لە `profiles/{UID}/...` دانراون. داتای کۆنی `localStorage` ناوخۆیی و جیاوازە لەسەر هەر ئامێر؛ بە شێوەی ئۆتۆماتیکی ناتوانرێت بیگوازرێتەوە بۆ داتابەیسی هاوبەش. کەتەلۆگەکە بەتاڵ دەست پێ دەکات و admin دەتوانێت بەرهەمەکان دووبارە زیاد بکات.