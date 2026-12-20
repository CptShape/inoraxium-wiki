# Project instructions

For Characters, Play, sheet migrations or spell and equipment automation, read [the character automation guide](docs/blueprints/character-automation.md) first. Follow the linked blueprint contract for each import format.

After changing `firestore.rules`, verify the changes against the local Firestore emulator and publish the rules to the Firebase project `ulunavir-wiki` using `firebase deploy --only firestore:rules --project ulunavir-wiki`. The project owner has authorized these rules-only deployments without a separate confirmation. Check the active release before deploying and verify the published content afterward.
