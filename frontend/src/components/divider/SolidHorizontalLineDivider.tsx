export default function SolidHorizontalLineDivider(props: {
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center mt-4 mb-4`}>
      <div
        className={`
        w-full 
        border-[1px] border-solid
        ${props.className}
        `}
      />
      <div
        className={`
        w-full 
        border-[1px] border-solid`}
      />
    </div>
  );
}
