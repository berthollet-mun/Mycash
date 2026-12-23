---
name: "Expertise Plus"
description: "Système de design sobre, institutionnel et lumineux pour le cabinet d'expertise comptable, d'audit et de conseil fiscal Expertise Plus."
---

## Overview

Expertise Plus incarne la rigueur financière, la transparence et l'accompagnement stratégique auprès des dirigeants, institutions et bailleurs de fonds. L'identité visuelle associe un bleu marine institutionnel profond à des surfaces blanches et gris perle très aérées, ponctuées d'accents doré chaud et vert émeraude pour hiérarchiser les appels à l'action et les pôles d'expertise.

La mise en page s'appuie sur un rythme éditorial moderne (Corporate / Modern) : de larges sections alternant fonds blancs, gris très doux et teintes pastel subtiles, des cartes nettes aux coins arrondis, une photographie humaine et authentique, et une hiérarchie typographique sans empattement d'une lisibilité irréprochable.

## Colors

La palette repose sur le bleu marine (`primary` et `primary-container`) comme ancre de confiance et d'autorité, associé à un doré sobre (`secondary` / `gold-accent`) et un vert émeraude (`tertiary` / `emerald-accent`) utilisés avec parcimonie pour les actions principales, les badges de spécialité et les repères visuels.

- **Primary (`#001428` / `#0F2942`) :** Autorité, rigueur comptable, en-têtes, navigation active et boutons principaux.
- **Secondary (`#7B5900` / `#C89B3C`) :** Distinction et conseil stratégique ; utilisé pour les filets d'accent, icônes clés et indicateurs de valeur.
- **Tertiary (`#00170F` / `#1B7A5E`) :** Croissance, conformité et sérénité ; utilisé pour les actions de prise de contact et les badges d'audit/formation.
- **Surfaces :** Fond général blanc cassé (`#FAF9FB`), cartes blanches (`#FFFFFF`), et bandes alternées (`#F5F3F5`, `#E9F1FF`, `#EAF6F1`) pour délimiter clairement les sections.

```yaml
colors:
  gold-accent: "#C89B3C"
  emerald-accent: "#1B7A5E"
  tint-navy: "#E9F1FF"
  tint-emerald: "#EAF6F1"
  tint-gold: "#FFEFD6"
  light:
    primary: "#001428"
    on-primary: "#FFFFFF"
    primary-container: "#0F2942"
    on-primary-container: "#D1E4FF"
    secondary: "#7B5900"
    on-secondary: "#FFFFFF"
    secondary-container: "#FFDEA4"
    on-secondary-container: "#261900"
    tertiary: "#00513C"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#BBFFE2"
    on-tertiary-container: "#002116"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FAF9FB"
    on-background: "#1B1C1E"
    surface: "#FAF9FB"
    surface-dim: "#DBD9DC"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F5F3F5"
    surface-container: "#EFEDF0"
    surface-container-high: "#E9E8EA"
    surface-container-highest: "#E3E2E4"
    on-surface: "#1B1C1E"
    surface-variant: "#E0E2EA"
    on-surface-variant: "#43474D"
    outline: "#74777E"
    outline-variant: "#C3C6CE"
    inverse-surface: "#0F2942"
    inverse-on-surface: "#F2F0F3"
    inverse-primary: "#B0C9E8"
  dark:
    primary: "#B0C9E8"
    on-primary: "#19324B"
    primary-container: "#0F2942"
    on-primary-container: "#D1E4FF"
    secondary: "#F0BF5C"
    on-secondary: "#412D00"
    secondary-container: "#8A6400"
    on-secondary-container: "#FFE9C6"
    tertiary: "#81D7B6"
    on-tertiary: "#003829"
    tertiary-container: "#002E21"
    on-tertiary-container: "#9CF4D1"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#121315"
    on-background: "#E3E2E4"
    surface: "#121315"
    surface-dim: "#121315"
    surface-bright: "#38393B"
    surface-container-lowest: "#0D0E10"
    surface-container-low: "#1B1C1E"
    surface-container: "#1F2022"
    surface-container-high: "#292A2C"
    surface-container-highest: "#343537"
    on-surface: "#E3E2E4"
    surface-variant: "#43474D"
    on-surface-variant: "#C3C6CE"
    outline: "#8D9198"
    outline-variant: "#43474D"
    inverse-surface: "#E3E2E4"
    inverse-on-surface: "#2F3032"
    inverse-primary: "#49607C"
```

## Typography

La typographie associe **Plus Jakarta Sans** pour les titres (caractère géométrique net, moderne et affirmé) et **Inter** pour tout le corps de texte, les formulaires et les libellés d'interface (excellente lisibilité sur écran à toutes les tailles, chiffres tabulaires nets). **Spline Sans Mono** est réservée aux références réglementaires ou métadonnées chiffrées.

```yaml
typography:
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 48px
    fontWeight: 700
    lineHeight: 56px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  headline-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 26px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

La mise en page utilise une grille CSS fluide à 12 colonnes sur desktop (largeur maximale de contenu `1280px`, marges latérales généreuses) qui se replie proprement sur 1 à 2 colonnes sur tablette (`768px`) et mobile (`320px`–`390px`). L'échelle d'espacement suit un pas de base de `4px` / `8px`.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section-sm: 48px
  section-lg: 80px
  page-margin: 24px
```

## Elevation & Depth

La hiérarchie visuelle privilégie la séparation par contraste de surface (`surface` vs `surface-container-lowest` vs `tint-navy` / `tint-emerald`) et par bordures fines (`outline-variant`) plutôt que par des ombres portées lourdes. Les cartes interactives utilisent une ombre ambiante très légère (`0 4px 20px rgba(15, 41, 66, 0.06)`) au repos et une élévation subtile au survol.

## Shapes

Les composants adoptent une géométrie accueillante et structurée : coins arrondis `md` (`12px`) pour les champs et petits blocs, `lg` (`16px`) à `xl` (`24px`) pour les cartes de services et visuels, et `full` (`9999px`) ou `DEFAULT` (`8px`) pour les boutons et badges.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Les transitions sont sobres, rapides et précises : pas d'effets superflus ni d'animations en boucle. Les changements d'état (survol de bouton, focus clavier, ouverture du menu mobile) s'exécutent en `150ms` à `250ms` en respectant `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Ton :** Professionnel, rassurant, rigoureux et accessible. Éviter le jargon inutile ; parler d'impact concret (transparence, conformité, sécurité financière).
- **Casse :** Casse de phrase (*Sentence case*) pour tous les titres et libellés de boutons, afin de préserver la lisibilité et l'élégance éditoriale.
- **Appels à l'action :** Verbes d'action précis orientés résultat (*Prendre rendez-vous*, *Découvrir nos services d'audit*, *S'abonner à la newsletter*).
- **Chiffres et coordonnées :** Toujours en `tabular-nums` pour les numéros de téléphone, statistiques et horaires.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
