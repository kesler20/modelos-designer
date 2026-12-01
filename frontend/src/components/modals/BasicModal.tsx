import Box from "@mui/material/Box";
import Modal from "@mui/material/Modal";
import "./ModalPalette.css";

// ============================================================ //
//                                                              //
//   BASIC MODAL                                                //
//                                                              //
//   Hosts workflow forms with shared modal colours and focus.  //
//   Children retain their existing callbacks and form layout.  //
//                                                              //
// ============================================================ //

const defaultStyle = {
  position: "absolute" as "absolute",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
};

export default function BasicModal(props: {
  open: boolean;
  customModal: any;
  handleClose: any;
  style?: any;
  palette?: "reference" | "original";
}) {
  return (
    <div>
      <Modal
        open={props.open}
        onClose={props.handleClose}
        aria-labelledby="modal-modal-title"
        aria-describedby="modal-modal-description"
      >
        <Box className={props.palette === "original" ? undefined : "workflow-modal workflow-modal-form"} sx={props.style ? props.style : defaultStyle}>
          {props.customModal}
        </Box>
      </Modal>
    </div>
  );
}
