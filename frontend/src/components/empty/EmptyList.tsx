import illustration from "../../assets/Goodies - Nope.png";

export default function EmptyList({ title }: { title: string }) {
  return <div className="flex min-h-[300px] w-full flex-col items-center justify-center border-4 border-dotted border-gray-200 bg-gray-50 p-3 text-center">
    <p className="text-2xl text-gray-500">{title}</p>
    <img src={illustration} alt="" width={200} height={200} className="h-[200px] w-[200px] object-contain" />
  </div>;
}
