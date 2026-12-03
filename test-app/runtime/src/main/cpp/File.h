/*
 * File.h
 *
 *  Created on: Jun 24, 2015
 *      Author: gatanasov
 */

#ifndef JNI_FILE_H_
#define JNI_FILE_H_

#include <ctime>
#include <string>

namespace tns {
class File {
    public:
        static std::string ReadText(const std::string& filePath);
        /*
         * `ok` distinguishes a file that could not be opened from one that is
         * genuinely empty — the plain overload renders both as "".
         */
        static std::string ReadText(const std::string& filePath, bool& ok);
        /*
         * Replaces the file atomically: readers of `filePath` see the previous
         * file or the complete new one, never a partial write. A non-negative
         * `modificationTime` becomes the file's mtime before it is published.
         */
        static bool WriteBinary(const std::string& filePath, const void* inData, int length,
                                time_t modificationTime = -1);
        /*
         * The whole file in a buffer the caller frees with delete[], or
         * nullptr (length 0) when it cannot be read in full.
         */
        static void* ReadBinary(const std::string& filePath, int& length);
    private:
        static const char* READ_BINARY;
};
}

#endif /* JNI_FILE_H_ */
