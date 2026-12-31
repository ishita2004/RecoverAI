---
id: G-7
title: Website help
for: admin
about: People, sign-in, system health and backup
---
## How to remove a person
Open People and access and press Remove next to the person. Type the key. A reason is not needed. The key is REMOVE_PERSON_KEY in the .env file. The person is signed out and cannot sign in again. Their name stays in the history, because the history must still say who decided what.

## How to bring a person back
Open People and access and press Bring back next to the person. Type the same key. The person can then sign in again.

## If the key is wrong
After 5 wrong keys you must wait five minutes. The key needs at least 12 characters. After a change in the .env file, run start-docker.cmd again.

## Sign-in with a code
A person chooses their name and gets a code with 6 digits by Gmail. A code works once, for five minutes. If no code arrives, look in the spam folder and ask for a new code after 30 seconds. One person can get 5 codes in 15 minutes.

## Sign-in without a code
If the button Sign in with Microsoft is there, a person can use a Microsoft account instead of a code. The password is typed on Microsoft's own page. After that the person chooses who they are. It works only at http://localhost:8080.

If the two Gmail lines and the two Entra lines in the .env file are empty, people sign in by choosing their name. Use this only for a demo on your own computer.

## System health
System health shows every part of the system and if it answers. If a part is down, look in Docker Desktop in the group recoverai-demo, and start it again.

## If the AI model does not answer
The sample cases still work, but new claims wait. Run check-ai-model.cmd to see the reason. The most common reasons are a wrong key or a wrong address in the .env file.

## Backup
start-docker.cmd makes a backup before every update. backup-docker.cmd makes one at any time while the website keeps running. The files are in the folder backups. They are not encrypted, so do not share them.

## Bring a backup back
Run restore-docker.cmd with the name of the backup. The present data is put aside and not deleted.

## Where the data is
Cases and history are in PostgreSQL and in a file in Docker. Papers can also be copied to Azure Blob Storage, in one folder for each claim. The company guides are in the folder company-guides there.

## Is the history safe
History records can only be added. Every record has a seal. The Activity log shows if somebody changed a record.
