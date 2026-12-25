import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageProvider } from '../../providers/languageProvider';
import { Credits } from './Credits';

// No WebGL here: each model says which version of it is on screen
jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div>{children}</div>,
  useFrame: () => {},
}));
jest.mock('../../components/3d/Airplane', () => ({
  Airplane: () => <i data-testid='airplane'>mine</i>,
}));
jest.mock('../../components/3d/OriginalAirplane', () => ({
  OriginalAirplane: () => <i data-testid='airplane'>original</i>,
}));
jest.mock('../../components/3d/Planet', () => ({ Planet: () => <i data-testid='planet'>mine</i> }));
jest.mock('../../components/3d/OriginalPlanet', () => ({ OriginalPlanet: () => <i data-testid='planet'>original</i> }));

// jsdom has no pointer events with a pointerType
const point = (type, node, pointerType) => {
  const event = createEvent[type](node);
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(node, event);
};

const airplaneChanges = () => screen.getByRole('button', { name: /modified the colors/i });
const planetChanges = () => screen.getByRole('button', { name: /updated the shape/i });

beforeEach(() => {
  // React warns about the lowercase three.js elements, which are only meant for the Canvas
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.setItem('language', 'en');
  render(<LanguageProvider><Credits /></LanguageProvider>);
});

afterEach(() => {
  console.error.mockRestore();
  localStorage.clear();
});

test('pointing at the changes shows the original model until the mouse leaves', () => {
  expect(screen.getByTestId('planet')).toHaveTextContent('mine');

  point('pointerOver', planetChanges(), 'mouse');
  expect(screen.getByTestId('planet')).toHaveTextContent('original');
  expect(screen.getByTestId('airplane')).toHaveTextContent('mine');
  expect(screen.getByText('Original')).toBeInTheDocument();

  // A click while hovering doesn't hide it
  fireEvent.click(planetChanges(), { detail: 1 });
  expect(screen.getByTestId('planet')).toHaveTextContent('original');

  point('pointerOut', planetChanges(), 'mouse');
  expect(screen.getByTestId('planet')).toHaveTextContent('mine');
  expect(screen.queryByText('Original')).not.toBeInTheDocument();
});

test('a tap shows the original and another one hides it', () => {
  const tap = (node) => {
    point('pointerOver', node, 'touch');
    point('pointerOut', node, 'touch');
    fireEvent.click(node, { detail: 1 });
  };

  tap(airplaneChanges());
  expect(screen.getByTestId('airplane')).toHaveTextContent('original');
  tap(planetChanges());
  expect(screen.getByTestId('airplane')).toHaveTextContent('mine');
  expect(screen.getByTestId('planet')).toHaveTextContent('original');
  tap(planetChanges());
  expect(screen.getByTestId('planet')).toHaveTextContent('mine');
});

test('the keyboard shows the original too, and leaving the text hides it', () => {
  airplaneChanges().focus();
  userEvent.keyboard('{enter}');
  expect(airplaneChanges()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByTestId('airplane')).toHaveTextContent('original');

  userEvent.tab();
  expect(screen.getByTestId('airplane')).toHaveTextContent('mine');
});

test('each model links to its own license', () => {
  expect(screen.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  expect(screen.getByRole('link', { name: 'CC BY-NC 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-nc/4.0/');
});
