const admin = require('firebase-admin');
admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: 'antwork-app-dev-01',
});
const db = admin.firestore();

const UID = 'RedactedUid08000000000000000';
const WS_ID = 'RedactedWorkspace01';

(async () => {
  const checks = [
    ['brand_dna/' + WS_ID + ' exists', async () => (await db.collection('brand_dna').doc(WS_ID).get()).exists],
    ['social_accounts (ws)', async () => (await db.collection('social_accounts').where('workspaceId', '==', WS_ID).count().get()).data().count],
    ['posts total (ws)', async () => (await db.collection('posts').where('workspaceId', '==', WS_ID).count().get()).data().count],
    ['posts drafts', async () => (await db.collection('posts').where('workspaceId', '==', WS_ID).where('status', '==', 'draft').count().get()).data().count],
    ['posts scheduled', async () => (await db.collection('posts').where('workspaceId', '==', WS_ID).where('status', '==', 'scheduled').count().get()).data().count],
    ['posts published', async () => (await db.collection('posts').where('workspaceId', '==', WS_ID).where('status', '==', 'published').count().get()).data().count],
    ['posts failed', async () => (await db.collection('posts').where('workspaceId', '==', WS_ID).where('status', '==', 'failed').count().get()).data().count],
    ['workspace_topics (ws)', async () => (await db.collection('workspace_topics').where('workspaceId', '==', WS_ID).count().get()).data().count],
    ['agent_conversations (ws)', async () => (await db.collection('agent_conversations').where('workspaceId', '==', WS_ID).count().get()).data().count],
    ['ai_chat_history (ws)', async () => (await db.collection('ai_chat_history').where('workspaceId', '==', WS_ID).count().get()).data().count],
  ];
  for (const [label, fn] of checks) {
    try { console.log(`${label.padEnd(32)} ${await fn()}`); }
    catch (e) { console.log(`${label.padEnd(32)} ERR ${e.message}`); }
  }
})().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
