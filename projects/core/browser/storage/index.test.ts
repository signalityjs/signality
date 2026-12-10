import { Component, ErrorHandler, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Serializers, storage } from './index';

describe(storage.name, () => {
  let mockLocalStorage: Record<string, string>;
  let mockSessionStorage: Record<string, string>;

  beforeEach(() => {
    mockLocalStorage = {};
    mockSessionStorage = {};

    const createStorageMock = (store: Record<string, string>) => {
      const mock = {
        getItem: jest.fn((key: string) => store[key] ?? null),
        setItem: jest.fn((key: string, value: string) => (store[key] = value)),
        removeItem: jest.fn((key: string) => delete store[key]),
        clear: jest.fn(() => Object.keys(store).forEach(key => delete store[key])),
        key: jest.fn((index: number) => Object.keys(store)[index] ?? null),
        get length() {
          return Object.keys(store).length;
        },
      };

      // Make the mock a genuine `Storage` so `storage()` uses the native
      // StorageEvent sync path (matches production localStorage/sessionStorage).
      Object.setPrototypeOf(mock, Storage.prototype);
      return mock;
    };

    Object.defineProperty(window, 'localStorage', {
      writable: true,
      value: createStorageMock(mockLocalStorage),
    });

    Object.defineProperty(window, 'sessionStorage', {
      writable: true,
      value: createStorageMock(mockSessionStorage),
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('string values', () => {
    @Component({ template: '{{ username() }}' })
    class TestComponent {
      readonly username = storage('username', 'guest');
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should return initial value when storage is empty', () => {
      const component = createComponent();

      expect(component.username()).toBe('guest');
    });

    it('should read value from storage', () => {
      mockLocalStorage['username'] = 'john';
      const component = createComponent();

      expect(component.username()).toBe('john');
    });

    it('should write value to storage on set', () => {
      const component = createComponent();

      component.username.set('alice');

      expect(component.username()).toBe('alice');
      expect(mockLocalStorage['username']).toBe('alice');
    });

    it('should remove value from storage when set to null', () => {
      mockLocalStorage['username'] = 'john';
      const component = createComponent();

      component.username.set(null as any);

      expect(mockLocalStorage['username']).toBeUndefined();
    });
  });

  describe('number values', () => {
    @Component({ template: '{{ count() }}' })
    class TestComponent {
      readonly count = storage('count', 0);
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should handle number serialization', () => {
      const component = createComponent();

      component.count.set(42);

      expect(component.count()).toBe(42);
      expect(mockLocalStorage['count']).toBe('42');
    });

    it('should handle Infinity', () => {
      const component = createComponent();

      component.count.set(Infinity);

      expect(component.count()).toBe(Infinity);
      expect(mockLocalStorage['count']).toBe('Infinity');
    });

    it('should handle NaN', () => {
      const component = createComponent();

      component.count.set(NaN);

      expect(component.count()).toBeNaN();
      expect(mockLocalStorage['count']).toBe('NaN');
    });
  });

  describe('boolean values', () => {
    @Component({ template: '{{ isActive() }}' })
    class TestComponent {
      readonly isActive = storage('isActive', false);
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should handle boolean serialization', () => {
      const component = createComponent();

      component.isActive.set(true);

      expect(component.isActive()).toBe(true);
      expect(mockLocalStorage['isActive']).toBe('true');

      component.isActive.set(false);

      expect(component.isActive()).toBe(false);
      expect(mockLocalStorage['isActive']).toBe('false');
    });
  });

  describe('object values', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly settings = storage('settings', { theme: 'dark', fontSize: 14 });
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should handle object serialization', () => {
      const component = createComponent();

      component.settings.set({ theme: 'light', fontSize: 16 });

      expect(component.settings()).toEqual({ theme: 'light', fontSize: 16 });
      expect(mockLocalStorage['settings']).toBe('{"theme":"light","fontSize":16}');
    });

    it('should read object from storage', () => {
      mockLocalStorage['settings'] = '{"theme":"light","fontSize":18}';
      const component = createComponent();

      expect(component.settings()).toEqual({ theme: 'light', fontSize: 18 });
    });
  });

  describe('Date values', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly lastVisit = storage('lastVisit', new Date('2024-01-01'));
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should handle Date serialization', () => {
      const component = createComponent();
      const date = new Date('2024-12-25');

      component.lastVisit.set(date);

      expect(component.lastVisit()).toEqual(date);
      expect(mockLocalStorage['lastVisit']).toBe(date.toISOString());
    });
  });

  describe('Map values', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly map = storage('map', new Map([['key1', 'value1']]));
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should handle Map serialization', () => {
      const component = createComponent();
      const newMap = new Map([
        ['key1', 'value1'],
        ['key2', 'value2'],
      ]);

      component.map.set(newMap);

      expect(component.map()).toEqual(newMap);
      expect(mockLocalStorage['map']).toBe('[["key1","value1"],["key2","value2"]]');
    });
  });

  describe('Set values', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly set = storage('set', new Set([1, 2, 3]));
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should handle Set serialization', () => {
      const component = createComponent();
      const newSet = new Set([4, 5, 6]);

      component.set.set(newSet);

      expect(component.set()).toEqual(newSet);
      expect(mockLocalStorage['set']).toBe('[4,5,6]');
    });
  });

  describe('sessionStorage', () => {
    @Component({ template: '{{ token() }}' })
    class TestComponent {
      readonly token = storage('token', '', { type: 'session' });
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should use sessionStorage instead of localStorage', () => {
      const component = createComponent();

      component.token.set('abc123');

      expect(component.token()).toBe('abc123');
      expect(mockSessionStorage['token']).toBe('abc123');
      expect(mockLocalStorage['token']).toBeUndefined();
    });
  });

  describe('mergeResolver option', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly settings = storage(
        'settings',
        { theme: 'dark', fontSize: 14, newProp: true },
        {
          mergeResolver: (stored, initial) => ({ ...initial, ...stored }),
        }
      );
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should merge stored value with initial value', () => {
      mockLocalStorage['settings'] = '{"theme":"light"}';
      const component = createComponent();

      expect(component.settings()).toEqual({ theme: 'light', fontSize: 14, newProp: true });
    });
  });

  describe('reactive key', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly keySignal = signal('key1');
      readonly value = storage(this.keySignal, 'default');
    }

    it('should react to key changes', () => {
      mockLocalStorage['key1'] = 'value1';
      mockLocalStorage['key2'] = 'value2';
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();

      expect(fixture.componentInstance.value()).toBe('value1');

      fixture.componentInstance.keySignal.set('key2');
      fixture.detectChanges();

      expect(fixture.componentInstance.value()).toBe('value2');
    });
  });

  describe('tab sync', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly shared = storage('shared', 'initial');
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should sync changes from other tabs', () => {
      const component = createComponent();

      expect(component.shared()).toBe('initial');

      // Simulate storage event from another tab
      // jsdom rejects mock Storage objects in the StorageEvent constructor,
      // so we create a base event and override readonly properties via defineProperties
      const storageEvent = new StorageEvent('storage');
      Object.defineProperties(storageEvent, {
        key: { value: 'shared' },
        newValue: { value: 'updated' },
        oldValue: { value: 'initial' },
        storageArea: { value: window.localStorage },
      });

      window.dispatchEvent(storageEvent);

      expect(component.shared()).toBe('updated');
    });
  });

  describe('Serializers', () => {
    it.each(['12abc', '1,5', '', ' ', 'null'])('number should reject %j', raw => {
      expect(() => Serializers.number.read(raw)).toThrow(SyntaxError);
    });

    it.each([
      ['42', 42],
      ['-1.5', -1.5],
      ['1e+21', 1e21],
      ['Infinity', Infinity],
      ['-Infinity', -Infinity],
    ])('number should read %j', (raw, expected) => {
      expect(Serializers.number.read(raw)).toBe(expected);
    });

    it('number should read NaN', () => {
      expect(Serializers.number.read('NaN')).toBeNaN();
    });

    it.each(['abc', '', 'TRUE', '1'])('boolean should reject %j', raw => {
      expect(() => Serializers.boolean.read(raw)).toThrow(SyntaxError);
    });

    it('boolean should read true and false', () => {
      expect(Serializers.boolean.read('true')).toBe(true);
      expect(Serializers.boolean.read('false')).toBe(false);
    });

    it.each(['', ' ', '1.5', 'abc'])('bigint should reject %j', raw => {
      expect(() => Serializers.bigint.read(raw)).toThrow(SyntaxError);
    });

    it('bigint should read an integer', () => {
      expect(Serializers.bigint.read('12')).toBe(12n);
    });

    it.each(['abc', ''])('date should reject %j', raw => {
      expect(() => Serializers.date.read(raw)).toThrow(SyntaxError);
    });

    it.each(['null', '"ab"', '{}'])('map and set should reject %j', raw => {
      expect(() => Serializers.map.read(raw)).toThrow(TypeError);
      expect(() => Serializers.set.read(raw)).toThrow(TypeError);
    });
  });

  describe('read errors', () => {
    let handleError: jest.Mock;

    beforeEach(() => {
      handleError = jest.fn();
      TestBed.configureTestingModule({
        providers: [{ provide: ErrorHandler, useValue: { handleError } }],
      });
    });

    // Each component gets its own template so Angular doesn't report a component ID collision.
    @Component({ template: '<i>{{ settings().theme }}</i>' })
    class SettingsComponent {
      readonly settings = storage('settings', { theme: 'dark' });
    }

    @Component({ template: '<b>{{ count() }}</b>' })
    class CountComponent {
      readonly count = storage('count', 0);
    }

    @Component({ template: '<s>{{ lastVisit().getTime() }}</s>' })
    class LastVisitComponent {
      readonly lastVisit = storage('lastVisit', new Date('2024-01-01'));
    }

    @Component({ template: '<u>{{ value().theme }}</u>' })
    class ReactiveKeyComponent {
      readonly keySignal = signal('first');
      readonly value = storage(this.keySignal, { theme: 'dark' });
    }

    @Component({ template: '<q>{{ tags().length }}</q>' })
    class TagsComponent {
      readonly tags = storage('tags', ['angular']);
    }

    @Component({ template: '<small>{{ day().getTime() }}</small>' })
    class InvalidDateComponent {
      readonly day = storage('day', new Date(NaN));
    }

    const createComponent = <T>(type: Type<T>): T => {
      const fixture = TestBed.createComponent(type);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    const failSetItem = () => {
      jest.mocked(window.localStorage.setItem).mockImplementation(() => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      });
    };

    const expectReported = (key: string, causeType: abstract new (...args: any[]) => unknown) => {
      expect(handleError).toHaveBeenCalledTimes(1);

      const [error] = handleError.mock.calls[0];
      expect(error.message).toBe(`[storage] Failed to read "${key}"`);
      expect(error.cause).toBeInstanceOf(causeType);
    };

    it('should fall back to the initial value when the stored value is not valid JSON', () => {
      mockLocalStorage['settings'] = '{"theme":';

      expect(createComponent(SettingsComponent).settings()).toEqual({ theme: 'dark' });
      expectReported('settings', SyntaxError);
      expect(mockLocalStorage['settings']).toBe('{"theme":');
    });

    it.each(['"light"', 'null', '[1]'])('should fall back when an object default reads %s', raw => {
      mockLocalStorage['settings'] = raw;

      expect(createComponent(SettingsComponent).settings()).toEqual({ theme: 'dark' });
      expectReported('settings', TypeError);
    });

    it('should fall back when an array default reads a non-array value', () => {
      mockLocalStorage['tags'] = '{"0":"vue"}';

      expect(createComponent(TagsComponent).tags()).toEqual(['angular']);
      expectReported('tags', TypeError);
    });

    it('should fall back when a number cannot be parsed', () => {
      mockLocalStorage['count'] = 'abc';

      expect(createComponent(CountComponent).count()).toBe(0);
      expectReported('count', SyntaxError);
    });

    it('should fall back when a date cannot be parsed', () => {
      mockLocalStorage['lastVisit'] = 'yesterday';

      expect(createComponent(LastVisitComponent).lastVisit()).toEqual(new Date('2024-01-01'));
      expectReported('lastVisit', SyntaxError);
    });

    it('should report and keep the initial value when it cannot be written', () => {
      // A non-empty storage that rejects writes is full, which `storage()` still treats as available.
      mockLocalStorage['other'] = 'value';
      failSetItem();

      expect(createComponent(SettingsComponent).settings()).toEqual({ theme: 'dark' });
      expect(handleError).toHaveBeenCalledTimes(1);

      const [error] = handleError.mock.calls[0];
      expect(error.message).toBe('[storage] Failed to write the initial value for "settings"');
      expect(error.cause).toBeInstanceOf(DOMException);
    });

    it('should report a failed initial write after a reactive key change', () => {
      mockLocalStorage['first'] = '{"theme":"light"}';
      const fixture = TestBed.createComponent(ReactiveKeyComponent);
      fixture.detectChanges();
      failSetItem();

      fixture.componentInstance.keySignal.set('missing');
      fixture.detectChanges();

      expect(fixture.componentInstance.value()).toEqual({ theme: 'dark' });
      expect(handleError).toHaveBeenCalledTimes(1);
      expect(handleError.mock.calls[0][0].message).toBe(
        '[storage] Failed to write the initial value for "missing"'
      );
    });

    it('should still throw when the initial value cannot be serialized', () => {
      expect(() => createComponent(InvalidDateComponent)).toThrow(RangeError);
      expect(handleError).not.toHaveBeenCalled();
    });

    it('should fall back when a reactive key points to an unreadable value', () => {
      mockLocalStorage['first'] = '{"theme":"light"}';
      mockLocalStorage['second'] = '{"theme":';
      const fixture = TestBed.createComponent(ReactiveKeyComponent);
      fixture.detectChanges();

      fixture.componentInstance.keySignal.set('second');
      fixture.detectChanges();

      expect(fixture.componentInstance.value()).toEqual({ theme: 'dark' });
      expectReported('second', SyntaxError);
    });

    it('should keep the current value when a synced value cannot be read', () => {
      const component = createComponent(SettingsComponent);
      component.settings.set({ theme: 'light' });

      const storageEvent = new StorageEvent('storage');
      Object.defineProperties(storageEvent, {
        key: { value: 'settings' },
        newValue: { value: '{"theme":' },
        oldValue: { value: '{"theme":"light"}' },
        storageArea: { value: window.localStorage },
      });
      window.dispatchEvent(storageEvent);

      expect(component.settings()).toEqual({ theme: 'light' });
      expectReported('settings', SyntaxError);
    });

    it('should keep the current value when a same-document change cannot be read', () => {
      const component = createComponent(SettingsComponent);
      component.settings.set({ theme: 'light' });

      window.dispatchEvent(
        new CustomEvent('signality-storage', {
          detail: {
            key: 'settings',
            oldValue: '{"theme":"light"}',
            newValue: '{"theme":',
            storageArea: window.localStorage,
          },
        })
      );

      expect(component.settings()).toEqual({ theme: 'light' });
      expectReported('settings', SyntaxError);
    });

    it('should still throw when set() cannot write', () => {
      const component = createComponent(SettingsComponent);
      failSetItem();

      expect(() => component.settings.set({ theme: 'light' })).toThrow('Quota exceeded');
      expect(handleError).not.toHaveBeenCalled();
    });

    it('should support a custom ErrorHandler that itself uses storage()', () => {
      TestBed.overrideProvider(ErrorHandler, {
        useFactory: () => {
          const lastError = storage('lastError', '');
          return { handleError: (error: Error) => lastError.set(error.message) };
        },
      });
      mockLocalStorage['settings'] = '{"theme":';

      expect(createComponent(SettingsComponent).settings()).toEqual({ theme: 'dark' });
      expect(mockLocalStorage['lastError']).toBe('[storage] Failed to read "settings"');
    });

    it('should log to the console when the ErrorHandler cannot be created yet', () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      TestBed.overrideProvider(ErrorHandler, {
        useFactory: () => {
          const lastError = storage('lastError', { message: '' });
          return { handleError: (error: Error) => lastError.set({ message: error.message }) };
        },
      });
      mockLocalStorage['settings'] = '{"theme":';
      mockLocalStorage['lastError'] = '{"message":';

      expect(createComponent(SettingsComponent).settings()).toEqual({ theme: 'dark' });
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError.mock.calls[0][0]).toMatchObject({
        message: '[storage] Failed to read "lastError"',
      });
      expect(mockLocalStorage['lastError']).toBe(
        '{"message":"[storage] Failed to read \\"settings\\""}'
      );
    });
  });

  describe('proxied storage (non-built-in)', () => {
    // A plain object is NOT an `instanceof Storage`, mimicking a proxied or
    // custom localStorage where a StorageEvent cannot be constructed. The outer
    // beforeEach installs a genuine-Storage mock, so override it here.
    beforeEach(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        writable: true,
        value: {
          getItem: jest.fn((key: string) => mockLocalStorage[key] ?? null),
          setItem: jest.fn((key: string, value: string) => (mockLocalStorage[key] = value)),
          removeItem: jest.fn((key: string) => delete mockLocalStorage[key]),
          clear: jest.fn(() =>
            Object.keys(mockLocalStorage).forEach(key => delete mockLocalStorage[key])
          ),
          key: jest.fn((index: number) => Object.keys(mockLocalStorage)[index] ?? null),
          get length() {
            return Object.keys(mockLocalStorage).length;
          },
        },
      });
    });

    @Component({ template: '' })
    class TestComponent {
      readonly shared = storage('shared', 'initial');
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should sync via CustomEvent when storage is not built-in', () => {
      const component = createComponent();

      expect(component.shared()).toBe('initial');

      // The refactored code listens for a CustomEvent (not StorageEvent) when
      // the storage is not an `instanceof Storage`.
      // Event name must match STORAGE_EVENT_NAME in index.ts.
      window.dispatchEvent(
        new CustomEvent('signality-storage', {
          detail: {
            key: 'shared',
            oldValue: 'initial',
            newValue: 'updated',
            storageArea: window.localStorage,
          },
        })
      );

      expect(component.shared()).toBe('updated');
    });
  });

  describe('same-document sync (built-in storage)', () => {
    // Two signals bound to the same key in the same document stay in sync via the
    // CustomEvent dispatched on write — the native `'storage'` event never fires
    // in the writing document.
    @Component({ template: '' })
    class TestComponent {
      readonly shared = storage('shared', 'initial');
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should sync sibling instances bound to the same key', () => {
      const writer = createComponent();
      const reader = createComponent();

      expect(reader.shared()).toBe('initial');

      writer.shared.set('updated');

      expect(writer.shared()).toBe('updated');
      expect(reader.shared()).toBe('updated');
    });
  });

  describe('nullish initial value', () => {
    interface User {
      readonly name: string;
    }

    @Component({ template: '{{ user()?.name }}' })
    class InferredComponent {
      readonly user = storage<User | null>('user', null);
    }

    @Component({ template: '<p>{{ user()?.name }}</p>' })
    class ExplicitComponent {
      readonly user = storage<User | null>('user', null, { serializer: Serializers.object });
    }

    const createComponent = <T>(type: Type<T>): T => {
      const fixture = TestBed.createComponent(type);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should warn when no serializer is passed', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      createComponent(InferredComponent);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('"user" is null'));
    });

    it('should not warn when a serializer is passed', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

      createComponent(ExplicitComponent);

      expect(warn).not.toHaveBeenCalled();
    });

    it('should round-trip an object with an explicit serializer', () => {
      createComponent(ExplicitComponent).user.set({ name: 'john' });

      expect(mockLocalStorage['user']).toBe('{"name":"john"}');
      expect(createComponent(ExplicitComponent).user()).toEqual({ name: 'john' });
    });
  });

  describe('custom serializer', () => {
    @Component({ template: '' })
    class TestComponent {
      readonly custom = storage('custom', 10, {
        serializer: {
          write: (v: number) => `custom-${v}`,
          read: (s: string) => Number(s.replace('custom-', '')),
        },
      });
    }

    const createComponent = () => {
      const fixture = TestBed.createComponent(TestComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    };

    it('should use custom serializer', () => {
      const component = createComponent();

      component.custom.set(42);

      expect(component.custom()).toBe(42);
      expect(mockLocalStorage['custom']).toBe('custom-42');
    });
  });
});
