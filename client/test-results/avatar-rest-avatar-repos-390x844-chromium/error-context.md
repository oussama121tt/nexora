# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: avatar-rest.spec.ts >> avatar repos 390x844
- Location: e2e\avatar-rest.spec.ts:12:3

# Error details

```
Test timeout of 120000ms exceeded.
```

# Page snapshot

```yaml
- generic [ref=e2]:
  - banner [ref=e3]:
    - heading "Avatar VRM Chat" [level=1] [ref=e4]
    - generic [ref=e5]: "État: idle"
  - main [ref=e6]:
    - generic [ref=e9]:
      - generic [ref=e10]: 🔇 Le son est désactivé
      - button "Activer le son" [ref=e11] [cursor=pointer]
    - complementary [ref=e12]:
      - log [ref=e13]
      - generic [ref=e14]:
        - generic [ref=e15]:
          - textbox "Message" [ref=e16]:
            - /placeholder: Écrivez votre message...
          - button "Envoyer" [ref=e17] [cursor=pointer]
          - button "Parler" [ref=e18] [cursor=pointer]: 🎤
          - button "Interrompre" [disabled] [ref=e19]: ⏹
        - generic [ref=e20]:
          - text: Moteur de voix
          - combobox "Moteur de voix" [ref=e21]:
            - option "Auto" [selected]
            - option "Serveur"
            - option "Navigateur"
          - text: Voix
          - combobox "Voix" [ref=e22]:
            - option "Défaut" [selected]
            - option "Microsoft Hortense - French (France) (fr-FR)"
            - option "Microsoft Julie - French (France) (fr-FR)"
            - option "Microsoft Paul - French (France) (fr-FR)"
  - group [ref=e23]:
    - generic "Debug" [ref=e24] [cursor=pointer]
```