const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');

// Initialize Firebase Admin using Environment Variables (Safe for Render)
const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore();
const app = express();

app.use(cors());
app.use(express.json());

// --- THE IN-MEMORY CACHE ---
let leaderboardCache = null;

// 1. UPTIME ROBOT ENDPOINT (Prevents the server from sleeping)
app.get('/ping', (req, res) => {
    res.status(200).send('Pong! I am awake.');
});

// 2. GET LEADERBOARD (0 Firebase reads if cached!)
app.get('/api/leaderboard', async (req, res) => {
    try {
        if (leaderboardCache) {
            return res.status(200).json(leaderboardCache);
        }

        console.log("Cache miss! Fetching from Firebase...");
        const snapshot = await db.collection('leaderboard')
            .orderBy('score', 'desc')
            .limit(10)
            .get();

        leaderboardCache = snapshot.docs.map(doc => doc.data());
        return res.status(200).json(leaderboardCache);
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
});

// 3. POST SCORE (Updates Firebase, and clears the cache ONLY if a write happens)
app.post('/api/score', async (req, res) => {
    const { userId, username, profilePictureUrl, score } = req.body;
    if (!userId || score === undefined) return res.status(400).json({ error: "Missing data" });

    try {
        const docRef = db.collection('leaderboard').doc(userId);
        const doc = await docRef.get();

        let shouldWrite = false;

        if (!doc.exists) {
            shouldWrite = true;
        } else {
            const data = doc.data();
            // Only write if the new score is higher, OR if their profile picture/name changed
            if (score > data.score || username !== data.username || profilePictureUrl !== data.profilePictureUrl) {
                shouldWrite = true;
            }
        }

        if (shouldWrite) {
            const newScore = doc.exists ? Math.max(score, doc.data().score || 0) : score;
            await docRef.set({
                userId,
                username,
                profilePictureUrl,
                score: newScore,
                updatedAt: Date.now()
            }, { merge: true });

            // INVALIDATE THE CACHE! The next time someone requests the leaderboard, it will rebuild.
            leaderboardCache = null; 
        }

        return res.status(200).json({ success: true, updated: shouldWrite });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
