import Header from "../../../components/header/Header";

const ShortcutSection = (props: {
  title: string;
  shortcuts: { description: string; keys: string[] }[];
  light: boolean;
}) => (
  <div className="mb-8">
    <h2
      className={`text-xs font-semibold mb-2 ${
        props.light ? "text-gray-500" : "text-gray-400"
      }`}
    >
      {props.title}
    </h2>
    <div className="grid grid-cols-1 gap-2">
      {props.shortcuts.map((shortcut, index) => (
        <div key={index} className="flex items-center">
          <span
            className={`text-xs mr-2 w-40 ${
              props.light ? "text-gray-600" : "text-gray-400"
            }`}
          >
            {shortcut.description}
          </span>
          <div className="flex items-center space-x-1">
            {shortcut.keys.map((key, keyIndex) => (
              <span
                key={keyIndex}
                className={`px-2 py-1 rounded text-xs font-medium border ${
                  props.light
                    ? "bg-gray-200 text-gray-500 border-gray-300 bg-opacity-50 backdrop-filter backdrop-blur-sm"
                    : "bg-gray-800 text-gray-300 border-gray-700 bg-opacity-50 backdrop-filter backdrop-blur-sm  "
                }`}
              >
                {key}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>
);

export default function DSDEmptyState({ popup = false, schema = false }: { popup?: boolean; schema?: boolean }) {
  const shortcutSections = schema ? [
    {
      title: "Create and Rename Tables",
      shortcuts: [
        { description: "Add table", keys: ["Ctrl", "Shift", "Enter"] },
        { description: "Rename table", keys: ["Double-click table title"] },
      ],
    },
    {
      title: "When a Table Has Focus",
      shortcuts: [
        { description: "Add column to table", keys: ["Shift", "Enter"] },
      ],
    },
    {
      title: "When a Table Is Selected",
      shortcuts: [{ description: "Remove last column or table", keys: ["Ctrl", "Shift", "Backspace"] }],
    },
  ] : [
    {
      title: "Add Inputs and Outputs",
      shortcuts: [
        { description: "Add Variable Card", keys: ["Control", "Shift", "V"] },
        { description: "Add Output Card", keys: ["Control", "Shift", "O"] },
      ],
    },
    {
      title: "Create System Components",
      shortcuts: [{ description: "Open add element", keys: ["Control", "Shift", "C"] }],
    },
    {
      title: "Select and Move Nodes",
      shortcuts: [
        { description: "Box-select nodes", keys: ["Shift", "Drag on blank canvas"] },
        { description: "Select individual nodes", keys: ["Ctrl", "Click node"] },
        { description: "Move selected nodes", keys: ["Drag a selected node"] },
      ],
    },
  ];
  return (
    <div className={popup ? "rounded-xl bg-white" : "absolute top-[40%] left-[15%] rounded-xl border border-white/70 bg-white/30 shadow-sm backdrop-blur-sm"}>
      <div className={`flex items-center justify-center p-8`}>
        <div className="max-w-2xl w-full">
          <Header title={schema ? "Shortcuts" : "Start Building Systems"} category={schema ? "SQL Schema Designer" : "Workflow Designer"} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <ShortcutSection title="Help" shortcuts={[{ description: "Show shortcuts", keys: ["Ctrl", ","] }]} light />
            {shortcutSections.map((section, index) => (
              <ShortcutSection
                key={index}
                title={section.title}
                shortcuts={section.shortcuts}
                light
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
