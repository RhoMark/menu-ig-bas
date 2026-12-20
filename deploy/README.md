# Déploiement de Mijoterie sur le VPS — lamijoterie.eu

| Adresse | Dossier sur le VPS | Contenu |
|---|---|---|
| `lamijoterie.eu` (`www` → redirection) | `/srv/mijoterie/site/current` | site vitrine : sources dans `site/`, assemblé par `scripts/build-site.sh` (aperçu local : voir son en-tête) |
| `app.lamijoterie.eu` | `/srv/mijoterie/app/current` | l'application (production) |
| `beta.lamijoterie.eu` | `/srv/mijoterie/beta/current` | préproduction : chaque version y passe AVANT la production |
| `sync.lamijoterie.eu` | — | API du serveur de synchro (`sync-server/`), aussi servie sous `app…/api/` |

Configuration Caddy : `deploy/lamijoterie.caddy` (HTTPS Let's Encrypt, aucun journal
d'accès, en-têtes de sécurité, CSP). Mise en ligne : `scripts/deploy.sh`.

## Installation sur le VPS (une seule fois, commandes `sudo` lancées par HedgeX)

### 1. Utilisateur de déploiement + dossiers

```bash
sudo useradd --create-home --shell /bin/bash mijoterie-deploy
sudo install -d -o mijoterie-deploy -g mijoterie-deploy -m 0755 \
  /srv/mijoterie /srv/mijoterie/site /srv/mijoterie/app /srv/mijoterie/beta \
  /srv/mijoterie/site/releases /srv/mijoterie/app/releases /srv/mijoterie/beta/releases
which rrsync || ls /usr/share/doc/rsync/scripts/    # rrsync = rsync restreint à un dossier
```

`mijoterie-deploy` n'a **pas** de sudo. Sa clé ne peut rien faire d'autre qu'un rsync dans
`/srv/mijoterie` (étape 3).

### 2. Clé de déploiement sur le mini-PC (YubiKey)

```bash
ssh-keygen -t ecdsa-sk -f ~/.ssh/mijoterie_deploy_sk -C "mijoterie-deploy"
```

(Type `ecdsa-sk` : `ed25519-sk` est refusé par la YubiKey 5Ci firmware 5.4.3 avec
OpenSSH 10.6, message « Key enrollment failed ».)

Clé « -sk » : la partie secrète reste dans la YubiKey, chaque mise en ligne demande de la
toucher. Ajouter à `~/.ssh/config` :

```
Host mijoterie-deploy
    HostName 178.105.55.216
    User mijoterie-deploy
    IdentityFile ~/.ssh/mijoterie_deploy_sk
    IdentitiesOnly yes
    IdentityAgent none
    # Une seule connexion (donc un seul contact YubiKey) par mise en ligne
    ControlMaster auto
    ControlPath ~/.ssh/cm-%r@%h:%p
    ControlPersist 120
```

### 3. Autoriser la clé, limitée à rsync dans /srv/mijoterie

Sur le VPS, une seule ligne dans `/home/mijoterie-deploy/.ssh/authorized_keys` (contenu de
`~/.ssh/mijoterie_deploy_sk.pub` après le préfixe) :

```
command="/usr/bin/rrsync /srv/mijoterie",restrict sk-ecdsa-sha2-nistp256@openssh.com AAAA… mijoterie-deploy
```

```bash
sudo install -d -o mijoterie-deploy -g mijoterie-deploy -m 0700 /home/mijoterie-deploy/.ssh
sudo nano /home/mijoterie-deploy/.ssh/authorized_keys
sudo chown mijoterie-deploy: /home/mijoterie-deploy/.ssh/authorized_keys
sudo chmod 0600 /home/mijoterie-deploy/.ssh/authorized_keys
sudo sshd -T | grep -iE '^(allowusers|allowgroups)'   # si une liste existe : y ajouter mijoterie-deploy
```

Test depuis le mini-PC : `rsync --list-only mijoterie-deploy:` → liste `app beta site`.

### 4. Caddy

```bash
sudo install -d /etc/caddy/sites
sudo install -m 0644 lamijoterie.caddy /etc/caddy/sites/lamijoterie.caddy
grep -q 'import sites/\*.caddy' /etc/caddy/Caddyfile || echo 'import sites/*.caddy' | sudo tee -a /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

Caddy obtient seul les certificats HTTPS dès que le DNS pointe sur le VPS.

### 5. Premières mises en ligne (depuis le mini-PC)

```bash
bash scripts/deploy.sh site     # page « bientôt » sur lamijoterie.eu
bash scripts/deploy.sh beta     # l'app actuelle sur beta.lamijoterie.eu
```

`app.lamijoterie.eu` reste vide tant que le transfert des données (étape D4 du plan) n'est
pas prêt : les utilisateurs actuels restent sur l'adresse github.io.

### 6. Statistiques pour le tableau de bord (comptes, jamais d'adresse IP)

`deploy/stats/` compte chaque heure :
- la fréquentation du site et de l'app, à partir d'un journal Caddy **sans IP**
  (snippet `journal`), vidé aussitôt compté ;
- les métadonnées des foyers de la synchro (base ouverte en lecture seule, sous
  `mijoterie-sync`).

Il ne garde que des totaux dans `/var/lib/mijoterie-stats/`. Le tableau de bord local les
lit avec une clé dédiée, limitée à la **lecture** de ce dossier.

⚠️ Ordre : mettre en ligne la page Confidentialité à jour **avant** d'activer le journal Caddy.

Depuis le mini-PC :

```bash
cd ~/Documents/Claude/Projects/"La Mijoterie"
scp deploy/stats/* deploy/lamijoterie.caddy ~/.ssh/mijoterie_stats.pub nexus-prod:/tmp/
ssh -t nexus-prod
```

Sur le VPS :

```bash
# Programme + minuterie horaire
sudo install -d -m 0755 /opt/mijoterie-stats /var/lib/mijoterie-stats
sudo install -m 0644 /tmp/stats.mjs /tmp/foyers.mjs /opt/mijoterie-stats/
sudo install -m 0644 /tmp/mijoterie-stats.service /tmp/mijoterie-stats.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mijoterie-stats.timer
sudo systemctl start mijoterie-stats.service && head -c 300 /var/lib/mijoterie-stats/foyers.json; echo

# Clé du tableau de bord : lecture seule de /var/lib/mijoterie-stats, rien d'autre
echo "command=\"/usr/bin/rrsync -ro /var/lib/mijoterie-stats\",restrict $(cat /tmp/mijoterie_stats.pub)" | sudo tee -a /home/mijoterie-deploy/.ssh/authorized_keys

# Journal Caddy sans IP (APRÈS la mise en ligne de la page Confidentialité)
sudo cp /etc/caddy/sites/lamijoterie.caddy /etc/caddy/sites/lamijoterie.caddy.bak-$(date +%F)
sudo install -m 0644 /tmp/lamijoterie.caddy /etc/caddy/sites/lamijoterie.caddy
# Créer les journaux AVANT la validation : lancée en root, « caddy validate » les
# créerait au nom de root et Caddy (utilisateur caddy) ne pourrait plus les ouvrir.
sudo install -m 0600 -o caddy -g caddy /dev/null /var/log/caddy/mijoterie-site.log
sudo install -m 0600 -o caddy -g caddy /dev/null /var/log/caddy/mijoterie-app.log
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
rm -f /tmp/stats.mjs /tmp/foyers.mjs /tmp/mijoterie-stats.* /tmp/lamijoterie.caddy /tmp/mijoterie_stats.pub
```

Retour en arrière du journal : remettre le `.bak-…`, `caddy validate`, `systemctl reload caddy`.

### 7. CSP stricte (V2.191.0) — en deux temps, préproduction d'abord

Depuis V2.191.0 l'app n'a plus de script inline ni de Babel dans le navigateur :
la politique peut interdire tout script qui ne vient pas de l'app (`script-src 'self'`).
Le snippet `csp_app_strict` est déjà branché sur **beta** ; la production garde
`csp_app` (ancienne politique) tant que la préproduction n'est pas validée.

1. Mettre l'app V2.191.0 sur beta, installer ce fichier Caddy (mêmes commandes
   qu'au §6 : sauvegarde `.bak-…`, `install`, `caddy validate`, `systemctl reload caddy`).
2. Tester beta sur iPhone + ordi : démarrage, fiche recette, export PDF, synchro, QR.
   Console du navigateur : aucune ligne « Content-Security-Policy ».
3. Production : `bash scripts/deploy.sh app`, puis dans ce fichier remplacer
   `import csp_app` par `import csp_app_strict` dans le bloc `app.lamijoterie.eu`,
   supprimer le snippet `(csp_app)` devenu inutile, et réinstaller.

## Utilisation courante

```bash
bash scripts/deploy.sh beta             # 1. préproduction
#    → tester sur iPhone + ordi
bash scripts/deploy.sh prod             # 2. production (refuse si beta n'a pas la même version)
bash scripts/deploy.sh prod --rollback  # retour à la release précédente (instantané)
bash scripts/deploy.sh beta --dry-run   # simulation
```

- On déploie uniquement ce qui est **commité** (`git archive HEAD`).
- Chaque mise en ligne crée `releases/<date>-<version>/` ; les fichiers inchangés sont des
  liens physiques vers la release précédente (seules les différences sont envoyées).
- Après chaque mise en ligne, le script vérifie l'adresse (code 200 + version de `sw.js`).
  En cas d'échec, il revient tout seul à la release précédente.
- Ménage des vieilles releases : `rsync --list-only mijoterie-deploy:app/releases/`, puis
  suppression manuelle sur le VPS (garder au moins les 3 dernières).
