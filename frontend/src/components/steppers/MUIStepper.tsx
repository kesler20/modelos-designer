import { Stepper } from "@mui/material";
import Step from "@mui/material/Step";
import StepLabel from "@mui/material/StepLabel";
import * as React from "react";

interface ILinearStepperProps {
  steps: string[];
  currentStep: number;
}

const LinearStepper: React.FunctionComponent<ILinearStepperProps> = (props) => {
  return (
    <Stepper
      activeStep={props.currentStep === -1 ? 0 : props.currentStep}
      alternativeLabel
      color="secondary"
    >
      {props.steps.map((label) => (
        <Step key={label}>
          <StepLabel>{label}</StepLabel>
        </Step>
      ))}
    </Stepper>
  );
};

export default LinearStepper;
