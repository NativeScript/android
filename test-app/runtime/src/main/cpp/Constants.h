#ifndef CONSTANTS_H_
#define CONSTANTS_H_

#include <string>

class Constants {
    public:
        const static char CLASS_NAME_LOCATION_SEPARATOR = '_';

        // Set once, by the first Runtime::Init; read-only afterwards.
        static std::string APP_ROOT_FOLDER_PATH;
        static std::string V8_STARTUP_FLAGS;
        static bool V8_CACHE_COMPILED_CODE;
        // Folders, with a trailing slash: the metadata of C libraries for this
        // ABI, and the app's own native libraries, which may be inside the APK
        // instead.
        static std::string NATIVE_METADATA_PATH;
        static std::string NATIVE_LIBRARY_PATH;

    private:
        Constants() {
        }
};

#endif /* CONSTANTS_H_ */
