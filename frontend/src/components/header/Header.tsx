export default function Header(props: {
  category: string;
  title: string;
  onClick?: (e: any) => void;
  className?: string;
}) {
  return (
    <div className={props.className} onClick={props.onClick}>
      <p className="paragraph-text">{props.category}</p>
      <p className={`header-text tracking-tight`}>{props.title}</p>
    </div>
  );
}
