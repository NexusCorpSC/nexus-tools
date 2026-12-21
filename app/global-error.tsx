"use client";

/**
 * Quand la mise en page racine elle-même échoue : ni styles, ni traductions,
 * ni barre du haut. Tout tient donc ici, en français et en anglais.
 */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="fr">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#062A43",
          color: "#CCE7FF",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <title>Nexus Tools</title>
        <main style={{ maxWidth: 480, padding: 24, textAlign: "center" }}>
          <h1>Nexus Tools est indisponible</h1>
          <p>Une erreur empêche le site de s&apos;afficher. Réessayez.</p>
          <p lang="en">Something keeps the site from loading. Try again.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              padding: "10px 20px",
              borderRadius: 8,
              border: 0,
              background: "#9ED0FF",
              color: "#062A43",
              font: "inherit",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Réessayer / Try again
          </button>
        </main>
      </body>
    </html>
  );
}
