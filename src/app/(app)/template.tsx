// Un template est recréé à chaque navigation : l'animation d'entrée rejoue sur chaque page.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
