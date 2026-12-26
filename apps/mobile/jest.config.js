module.exports = {
  preset: 'jest-expo',
  resolver: 'react-native-reanimated/jest/resolver',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@uno/protocol$': '<rootDir>/../../packages/protocol/src/index.ts',
    '^@uno/engine$': '<rootDir>/../../packages/engine/src/index.ts',
  },
};
