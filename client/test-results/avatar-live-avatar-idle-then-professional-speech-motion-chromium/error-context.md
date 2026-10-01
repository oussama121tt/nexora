# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: avatar-live.spec.ts >> avatar idle then professional speech motion
- Location: e2e\avatar-live.spec.ts:7:1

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
    - complementary [ref=e9]:
      - log [ref=e10]:
        - generic [ref=e11]: Bonjour
        - generic [ref=e12]: Bonjour ! Comment puis-je t'aider aujourd'hui ?
      - generic [ref=e13]:
        - generic [ref=e14]:
          - textbox "Message" [ref=e15]:
            - /placeholder: Écrivez votre message...
          - button "Envoyer" [ref=e16] [cursor=pointer]
          - button "Parler" [ref=e17] [cursor=pointer]: 🎤
          - button "Interrompre" [disabled] [ref=e18]: ⏹
        - generic [ref=e19]:
          - text: Moteur de voix
          - combobox "Moteur de voix" [ref=e20]:
            - option "Auto" [selected]
            - option "Serveur"
            - option "Navigateur"
          - text: Voix
          - combobox "Voix" [ref=e21]:
            - option "Défaut" [selected]
            - option "Microsoft Hortense - French (France) (fr-FR)"
            - option "Microsoft Julie - French (France) (fr-FR)"
            - option "Microsoft Paul - French (France) (fr-FR)"
  - group [ref=e22]:
    - generic "Debug" [ref=e23] [cursor=pointer]
```