import { memo } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

import { palette } from '@/theme/tokens';

export interface GlyphProps {
  color: string;
  size: number;
  testID?: string;
}

export const SkipGlyph = memo(function SkipGlyph({
  color,
  size,
  testID,
}: GlyphProps) {
  return (
    <Svg testID={testID} width={size} height={size} viewBox="0 0 48 48">
      <Circle
        cx={24}
        cy={24}
        r={15.5}
        fill="none"
        stroke={color}
        strokeWidth={4.4}
      />
      <Path
        d="M13.6 13.6L34.4 34.4"
        fill="none"
        stroke={color}
        strokeWidth={4.4}
        strokeLinecap="round"
      />
    </Svg>
  );
});

export const ReverseGlyph = memo(function ReverseGlyph({
  color,
  size,
  testID,
}: GlyphProps) {
  return (
    <Svg testID={testID} width={size} height={size} viewBox="0 0 48 48">
      <Path
        d="M10 19H35L28.5 12.5"
        fill="none"
        stroke={color}
        strokeWidth={4.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M38 29H13L19.5 35.5"
        fill="none"
        stroke={color}
        strokeWidth={4.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
});

export interface PinwheelGlyphProps {
  size: number;
  testID?: string;
}

export const PinwheelGlyph = memo(function PinwheelGlyph({
  size,
  testID,
}: PinwheelGlyphProps) {
  return (
    <Svg testID={testID} width={size} height={size} viewBox="0 0 48 48">
      <Path d="M24 24V5.5A18.5 18.5 0 0 1 42.5 24Z" fill={palette.red} />
      <Path d="M24 24H42.5A18.5 18.5 0 0 1 24 42.5Z" fill={palette.yellow} />
      <Path d="M24 24V42.5A18.5 18.5 0 0 1 5.5 24Z" fill={palette.green} />
      <Path d="M24 24H5.5A18.5 18.5 0 0 1 24 5.5Z" fill={palette.blue} />
      <Circle
        cx={24}
        cy={24}
        r={18.5}
        fill="none"
        stroke={palette.cream}
        strokeWidth={2.5}
      />
      <Circle
        cx={24}
        cy={24}
        r={20.75}
        fill="none"
        stroke={palette.ink}
        strokeWidth={2.5}
      />
    </Svg>
  );
});
