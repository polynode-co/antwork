# The Firebase emulators (Firestore, Auth, Storage) for `docker compose --profile emulators`.
# The same firebase-tools pin as scripts/start-emulators.js and `npm run test:rules`.
FROM node:26.14.0-alpine

RUN apk add --no-cache openjdk21-jre-headless \
    && npm install -g firebase-tools@13.35.1 \
    && firebase setup:emulators:firestore \
    && firebase setup:emulators:storage

WORKDIR /srv
COPY firebase.json start.sh ./

# The project's own rules are mounted at runtime (compose.yaml), so an edit to
# them needs a restart, not a rebuild.
CMD ["sh", "start.sh"]
