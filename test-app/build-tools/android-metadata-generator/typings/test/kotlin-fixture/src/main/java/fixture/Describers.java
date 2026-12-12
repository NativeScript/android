package fixture;

import org.jetbrains.annotations.Nullable;

public final class Describers {
    public interface Describer {
        String describe(int position);
    }

    public interface ListDescriber extends Describer {
    }

    public abstract static class BaseDescriber implements ListDescriber {
    }

    // Widens the return of a method its base class has only through an interface of its interface.
    public static class DayDescriber extends BaseDescriber {
        @Override
        public @Nullable String describe(int position) {
            return null;
        }
    }
}
