import { Composition, registerRoot } from "remotion";
import { Clip, FPS, totalFrames, type ClipProps } from "./Clip";

const sample: ClipProps = { ink: "#1d1a16", paper: "#f1e6c8", beats: [] };

const Root = () => (
  <Composition
    id="Clip"
    component={Clip}
    width={1080}
    height={1920}
    fps={FPS}
    durationInFrames={30}
    defaultProps={sample}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.max(30, totalFrames(props.beats)) })}
  />
);
registerRoot(Root);
