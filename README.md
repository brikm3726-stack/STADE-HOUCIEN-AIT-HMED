# STADE FOOD — Stade 3D & billetterie

Site immersif du **Stade Hocine Aït Ahmed** (Tizi Ouzou) : une seule page, le stade 3D en temps réel, de jour.

- À l'ouverture, le stade s'affiche directement **vu du ciel**, sans intro ni vidéo, et tourne doucement.
- Le stade est **intégré sur le site réel** : il est posé au centre de l'ovale vide de la photo aérienne « SURFACE SANS STADE », sous le ciel de la photo « CIEL DU SITE ».
- **Commandes** : glisser horizontalement pour tourner, verticalement pour incliner et voir le ciel. Molette ou pincement pour zoomer.
- **Billetterie** : un clic sur un bloc fait plonger la caméra sur un siège, et un clic sur un autre siège y déplace la caméra. Deux boutons seulement : **Vue du siège** et **Acheter un ticket** (réservation WhatsApp).
- **Contact** s'ouvre en panneau depuis la navigation.
- **Expérience VIP** (lien « VIP » ou bouton fauteuil de la barre des vues) : le défilement de la page pilote un parcours. La caméra s'approche de la loge VIP de la tribune d'honneur, les 6 panneaux de verre coulissent dans leurs logements, puis la caméra entre jusqu'aux fauteuils. « Réserver une place VIP » ouvre directement le bloc N3, et « Quitter » ou Échap ramène au stade.

## Ce que contient la scène 3D

- **Stade** : deux niveaux de tribunes, environ 15 000 sièges vert et jaune détaillés, allées blanches, loges VIP vitrées, toiture tendue qui couvre les tribunes hautes comme le vrai stade de Tizi Ouzou (bande intérieure blanche ondulée, extérieur vert), mâts, câbles, drapeaux de l'Algérie et de la JSK, façade en verre éclairée, coursives, tours d'escalier et 4 entrées monumentales.
- **Terrain** : pelouse en damier, buts avec filets, tunnel, bancs de touche, panneaux LED et écrans géants avec le logo de la JSK (aussi au-dessus de l'entrée principale).
- **Site réel** (`src/three/site.js`) : la photo aérienne sert de sol, à l'échelle (0,48 m par pixel, mesurée sur l'ovale) et sans déformation. Elle est tournée de 180° pour que sa place pavée tombe devant l'entrée principale. Les routes, pelouses, arbres et voitures restent ceux de la photo. Au-delà du cadre, le sol se prolonge en miroir, de plus en plus flou, jusqu'à l'horizon.
- **Arbres en volume** : les arbres de la photo sont détectés pixel par pixel, puis reçoivent un houppier 3D texturé par la photo elle-même. Vus du ciel, ils restent identiques à l'image ; vus de côté, ils ont du relief.
- **Ciel et soleil** : la photo du ciel est enroulée sur le dôme. Son soleil photographié est retiré puis redessiné en 3D (disque, halo, rayons) dans la direction des ombres de la photo aérienne (vers 48° de hauteur). Lumière, ombres portées du stade sur la photo et ombres des arbres vont donc dans le même sens.
- **Parvis** : dalles pavées, potelets, 2 fontaines, lampadaires LED et chemin pavé jusqu'à la place d'entrée de la photo. Les anciennes rues et le petit stade dessinés en 3D ne servent plus qu'en secours, si les photos ne chargent pas.
- **Jour / nuit** (bouton soleil/lune) et **7 vues caméra** (barre à droite).
- **Fluidité** : ombres calculées une seule fois, blocs de sièges hors écran non dessinés, décor statique figé, résolution plafonnée. Sur ordinateur, l'occlusion ambiante (GTAO) n'est gardée que si l'appareil tient au moins 50 images/s.

## Lancer le site

```bash
npm install        # une seule fois
npm run dev        # http://localhost:5173
npm run build      # version de production dans dist/
```

## À compléter

| Quoi | Où |
|---|---|
| **Numéro WhatsApp** qui reçoit les réservations (`213XXXXXXXXX`) | `src/config.js` → `whatsapp` |
| Téléphone, horaires des guichets, réseaux sociaux | `src/config.js` |
| **Vrais tarifs** par catégorie (VIP, honneur, latérale, virage) | `src/data/zones.js` → `CATEGORIES` |
| Retirer la mention « Prix indicatif » | `src/config.js` → `demoPrices: false` |
| Tribunes, nombre de blocs, catégories, portes | `src/data/zones.js` → `ZONES` |

> Les prix livrés sont des **exemples**. Ils sont signalés « Prix indicatif » sur le site tant que `demoPrices` vaut `true`.

## Photos du site

`public/images/site-surface.jpg` (sol) et `public/images/site-ciel.jpg` (ciel) sont des copies des photos du Bureau, qui restent intactes. Pour changer de photo de sol, il faut aussi mettre à jour le calage dans `src/three/site.js` (`SITE_PHOTO` : centre de l'ovale en pixels et échelle).

## Structure

```
src/
  config.js            infos (WhatsApp, horaires, prix d'exemple…)
  data/zones.js        tribunes, blocs, catégories et prix
  three/shape.js       forme du stade (super-ellipse) et extrusions
  three/stadium.js     stade 3D (tribunes, blocs, ~15 000 sièges numérotés, façade, terrain)
  three/roof.js        toiture tendue, mâts, câbles, drapeaux
  three/site.js        site réel : sol photo calé, ombres, arbres en volume, ciel photo et soleil
  three/vip.js         loge VIP 3D (fauteuils cuir, vitres coulissantes, éclairage, parcours caméra)
  three/streets.js     parvis, trottoirs, lampadaires (+ rues dessinées, en secours)
  three/stage.js       rendu, caméra, sélection bloc / place
  ui/arena.js          billetterie 3D (étiquettes, billet, vue depuis la place)
  ui/vip.js            expérience VIP au scroll (GSAP ScrollTrigger, étapes, réservation)
  ui/cart.js           « Mes billets », récapitulatif, envoi WhatsApp
  main.js              démarrage : construction du stade et vue du ciel
```

Options d'URL : `?q=low` force la 3D allégée et `?q=high` force la qualité maximale, sans adaptation automatique.

## Mise en ligne

Déposez le dossier `dist/` (créé par `npm run build`) sur Netlify, Vercel, GitHub Pages ou n'importe quel hébergement statique.
