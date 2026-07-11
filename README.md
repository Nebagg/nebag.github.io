# nebag.github.io
SYSTEME DE TABLEAU D'ENQUETEUR CID - LSPD
# LSPD Crime Investigation Division - Version Améliorée

Application web de gestion d'enquêtes criminelles pour GTA RP.

## Fonctionnalités nouvelles

### Tableau d'enquête (Murder Board)
- **Formes liées aux images** : Les cercles, lignes et flèches peuvent maintenant être dessinés directement sur les images importées
- **Post-it améliorés** : Plus d'espace pour le texte, scrolls automatiques
- **Texte avec formatage** : Possibilité de changer la taille (A-, A, A+) et mettre en gras
- **Blocs d'indices** : Nouveau type d'élément glissable avec plusieurs types :
  - 📷 Image
  - 💬 Témoignage
  - ❓ Interrogatoire
  - 🔍 Preuve
  - 🔬 Analyse
  - 📄 Rapport
  - 🎧 Audio
  - 🎥 Vidéo
  - 📋 Document
  - 📌 Autre

### Raccourcis clavier
- `S` - Sélection
- `P` - Pan (déplacer la vue)
- `N` - Nouveau post-it
- `T` - Zone de texte
- `I` - Importer une photo
- `A` - Flèche
- `C` - Cercle
- `D` - Nouvel indice
- `Ctrl+Z` - Annuler
- `Ctrl+Y` - Rétablir
- `Del` - Supprimer

## Utilisation

1. Ouvrir `index.html` dans un navigateur
2. Créer une nouvelle enquête
3. Utiliser le Murder Board pour organizer vos indices

## Persistance

Les données sont sauvegardées automatiquement dans le localStorage du navigateur.
