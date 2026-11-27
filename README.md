# Mon Garage 🚗🏍️

Carnet d'entretien familial pour voitures et motos : une appli web installable sur Android, qui fonctionne sans internet.

## Ce que fait l'appli

- **Véhicules** : ajout guidé en 5 étapes (voiture ou moto), modification, suppression, photo.
- **Entretiens suivis** : vidange, distribution, filtres, freins, pneus, chaîne, liquide de frein… avec un intervalle en km et/ou en mois, modifiable.
- **Code couleur** : vert = à jour, orange = bientôt (30 jours ou derniers km), rouge = en retard, gris = à renseigner.
- **« J'ai fait un entretien »** : date, km, ce qui a été fait, moi ou garage, coût, notes, photos de factures.
- **Historique complet** par véhicule et total dépensé.
- **Papiers** : contrôle technique, assurance, Crit'Air… avec renouvellement.
- **Kilométrage** : relevés successifs, estimation de la date de la prochaine vidange.
- **Dépenses** par année et par véhicule.
- **Sauvegarde / restauration** dans un fichier unique (photos comprises), envoi vers Drive ou par mail.
- **Exports** : carnet d'entretien PDF, historique pour Excel (CSV), échéances pour l'agenda (.ics), rappel dans Google Agenda.
- **Notifications** quotidiennes (si Android les autorise) et rappel de sauvegarde mensuel.
- **Hors ligne**, thème sombre automatique, mises à jour proposées dans l'appli.

Les données restent sur le téléphone (aucun serveur, aucun compte).

## Mise en ligne sur GitHub Pages (10 minutes, une seule fois)

1. Sur github.com, cliquez sur **New repository**, nommez-le `mon-garage` et mettez-le en **Public**. GitHub Pages gratuit exige un dépôt public ; les données de votre père n'y sont pas, elles restent sur son téléphone.
2. Dans le dépôt, cliquez sur **Add file → Upload files** et glissez **tout le contenu** du dossier (`index.html`, `app.js`, `core.js`, `styles.css`, `sw.js`, `manifest.webmanifest`, le dossier `icons`). Validez avec **Commit changes**.
3. Ouvrez **Settings → Pages**. Sous *Source*, choisissez **Deploy from a branch**, puis la branche **main** et le dossier **/ (root)**. Cliquez sur **Save**.
4. Une à deux minutes plus tard, l'appli est disponible à l'adresse `https://VOTRE-PSEUDO.github.io/mon-garage/`.

## Installation sur le téléphone de votre père

1. Ouvrez le lien dans **Chrome**.
2. Touchez **⋮ → Ajouter à l'écran d'accueil** (ou « Installer l'application »). L'appli propose aussi un bouton « Installer » directement.
3. L'icône « Mon Garage » apparaît sur l'écran d'accueil. L'appli s'ouvre ensuite en plein écran, même sans réseau.
4. Dans **Sauvegarde**, touchez **Activer les notifications**.

## Mettre à jour l'appli

Remplacez les fichiers dans le dépôt GitHub, et **augmentez le numéro de version** dans `sw.js` (`const VERSION = '1.0.1'`) ainsi que dans `app.js` (`APP_VERSION`). À l'ouverture suivante, l'appli affiche « Nouvelle version disponible ». Les données ne sont pas touchées.

## Bon à savoir

- **Sauvegardez régulièrement** (l'appli le rappelle chaque mois). Si Chrome est désinstallé ou ses données effacées, seule la sauvegarde permet de tout récupérer.
- Les intervalles proposés sont des valeurs courantes : réglez-les selon le carnet du constructeur de chaque véhicule.
- Android peut retarder les notifications automatiques. Pour une échéance importante, utilisez **« Ajouter à mon agenda »**.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Page de l'appli |
| `app.js` | Écrans, formulaires, sauvegarde, exports |
| `core.js` | Calcul des échéances et entretiens préréglés |
| `styles.css` | Apparence |
| `sw.js` | Fonctionnement hors ligne et rappels |
| `manifest.webmanifest` | Nom, icône, installation |
| `icons/` | Icônes de l'appli |
