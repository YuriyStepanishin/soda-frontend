# SODA GO Android update channel

This branch holds only publicly distributable signed Android application packages
and their version manifest. No signing keys, environment credentials, or databases
belong here.

The application checks manifest.json from this branch and shows an update only
if the published Android versionCode is higher than the installed one. It
downloads the listed parts in order, validates total byte count, SHA-256, package
name, version code/name and signer against the installed app, and passes the
verified APK to Android's installer. Android requires the user's confirmation.

To publish: build from mobile/soda-go, verify the unsigned artifact digest,
sign with the existing SODA GO production key without exposing the key, verify
signature and package metadata, and split the signed APK into consecutive
SODA-GO-VERSION.apk.part000, part001, etc. Publish all parts and manifest.json
atomically. Retain the previous release parts for devices with an in-flight
download. Use a higher Android versionCode for every release.
