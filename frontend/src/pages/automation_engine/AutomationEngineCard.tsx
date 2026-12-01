import { memo } from "react";
import { Handle, Position } from "reactflow";
import { AutomationEngineNodeState } from "./AutomationEnginePage";
import LoadingSpinner from "../../components/animated_components/LoadingSpinner";
import { SiTicktick } from "react-icons/si";
import { IoIosArrowForward } from "react-icons/io";
import { RiErrorWarningFill } from "react-icons/ri";

export default memo(
  ({ data }: { data: { title: string; state: AutomationEngineNodeState } }) => {
    return (
      <div
        className={`
      h-[60px] px-2 rounded-full
      ${
        data.state === AutomationEngineNodeState.IDLE &&
        "shadow-xl border-gray-200"
      }
      ${
        data.state === AutomationEngineNodeState.RUNNING &&
        "shadow-purple-200 shadow-lg border-purple-200"
      }
      ${
        data.state === AutomationEngineNodeState.SUCCESS &&
        "border-green-200 shadow-xl"
      }
      ${
        data.state === AutomationEngineNodeState.FAILED &&
        "border-red-200 shadow-xl"
      }
      border bg-white
      flex items-center justify-evenly
       hover:bg-gray-100
       `}
      >
        <Handle type="target" position={Position.Left} id={"targetHandle"} />
        <Handle type="source" position={Position.Right} id={"sourceHandle"} />
        {data.state === AutomationEngineNodeState.RUNNING && (
          <LoadingSpinner size={38} className="ml-2 mr-6" />
        )}
        {data.state === AutomationEngineNodeState.IDLE && (
          <div
            className={`
                flex justify-center items-center
                w-[38px] h-[38px]
                bg-gray-600
                rounded-full text-gray-200
                ml-2 mr-6`}
          >
            <IoIosArrowForward size={20} />
          </div>
        )}
        {data.state === AutomationEngineNodeState.SUCCESS && (
          <div
            className={`
                flex justify-center items-center
                w-[38px] h-[38px]
                bg-green-600
                rounded-full text-green-200
                ml-2 mr-6`}
          >
            <SiTicktick size={20} />
          </div>
        )}
        {data.state === AutomationEngineNodeState.FAILED && (
          <div
            className={`
                flex justify-center items-center
                w-[38px] h-[38px]
                bg-red-600
                rounded-full text-red-200
                ml-2 mr-6`}
          >
            <RiErrorWarningFill size={20} />
          </div>
        )}
        <h3 className="text-sm text-gray-500 pr-4">{data.title}</h3>
      </div>
    );
  },
);
