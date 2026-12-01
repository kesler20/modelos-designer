import { Avatar } from "@mui/material";

export default function UserProfileImage(props: { user?: { name?: string; picture?: string } }) {
  if (props.user === undefined) {
    return <Avatar className="rounded-full w-8 h-8">U</Avatar>;
  } else {
    if (props.user.picture) {
      return (
        <Avatar className="rounded-full w-8 h-8" src={props.user.picture} />
      );
    } else {
      if (props.user.name === undefined) {
        return <Avatar className="rounded-full w-8 h-8">U</Avatar>;
      } else {
        return (
          <Avatar className="rounded-full w-8 h-8">
            {props.user.name[0].toUpperCase()}
          </Avatar>
        );
      }
    }
  }
}
