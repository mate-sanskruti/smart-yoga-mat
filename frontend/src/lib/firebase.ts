// ─── Firebase configuration — SmartMat project ───────────────────────────

import { initializeApp, type FirebaseApp } from 'firebase/app'
import { getDatabase, type Database } from 'firebase/database'
import { getAuth, signInAnonymously, type Auth } from 'firebase/auth'

const firebaseConfig = {
  apiKey:            'AIzaSyCZfd9RB8usw6yagNDOZckDsrb-bzcKUIM',
  authDomain:        'smartmat-77b5d.firebaseapp.com',
  databaseURL:       'https://smartmat-77b5d-default-rtdb.firebaseio.com',
  projectId:         'smartmat-77b5d',
  storageBucket:     'smartmat-77b5d.firebasestorage.app',
  messagingSenderId: '753891832122',
  appId:             '1:753891832122:web:9c1d76df667853baa02003',
  measurementId:     'G-XPR9LSRYQZ',
}

export const firebaseApp: FirebaseApp = initializeApp(firebaseConfig)
export const db: Database             = getDatabase(firebaseApp)
export const auth: Auth               = getAuth(firebaseApp)

// Sign in anonymously so rules with "auth != null" are satisfied.
// This is silent — no user-facing login flow.
signInAnonymously(auth).catch((err) => {
  console.warn('[Firebase] Anonymous sign-in failed:', err?.code ?? err)
})
