import styled, { keyframes } from "styled-components";

export default function LoadingSpinner(props: {
  size?: number;
  className?: string;
  strokeWidth?: number;
  light?: boolean;
}) {
  const rotate = keyframes`
    0% {
      transform: rotate(0deg);
    }
    100% {
      transform: rotate(360deg);
    }
  `;

  const fadeIn = keyframes`
    0%,100% { opacity: 0.2 }
    50% { opacity: 0.5 }
  `;

  const Spinner = styled.div`
    border: ${props.strokeWidth ?? 8}px solid ${props.light ? "#ffffff66" : "#03c9d7"};
    border-top-color: ${props.light ? "#fff" : "#3498db"};
    border-radius: 50%;
    width: ${props.size}px;
    height: ${props.size}px;
    animation: ${rotate} 2s linear infinite;
  `;

  const Container = styled.div`
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100%;
    animation: ${props.light ? "none" : fadeIn} 2s infinite;
  `;

  return (
    <Container className={props.className}>
      <Spinner />
    </Container>
  );
}
